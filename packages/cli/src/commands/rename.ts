/**
 * `stitch rename`: rename an asset or a symbol declared in code, along with
 * every reference to it.
 */
import {
  ProjectSession,
  RenameError,
  renameAsset,
  renameSymbol,
  type RenameResult,
} from '@bscotch/gml-language-server';
import {
  ids,
  type RenameCandidate,
  type SymbolEntry,
  type TextEdit,
} from '@bscotch/gml-parser';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  jsonOption,
  printJson,
  projectOption,
  specOption,
  type Command,
} from '../command.ts';
import { CliError, findProject, findProjectSpecs } from '../context.ts';

interface EditReport {
  /** Project-relative, as it is after the rename */
  file: string;
  /** 1-based, before the rename */
  line: number;
  column: number;
}

interface RenameReport {
  kind: string;
  name: string;
  newName: string;
  dryRun: boolean;
  /** For assets: the asset's folder, before and after */
  folder?: { from: string; to: string };
  /** The files whose code changed (after the rename) */
  files: string[];
  edits: EditReport[];
}

/** `file:line:column` (1-based) of an offset in a project GML file */
function position(session: ProjectSession, file: string, offset: number) {
  const lines = session.analyzer.getFile(file)?.lines;
  const pos = lines?.positionAt(offset) ?? { line: 0, character: 0 };
  return { file, line: pos.line + 1, column: pos.character + 1 };
}

function where(session: ProjectSession, file: string, offset: number) {
  const p = position(session, file, offset);
  return `${p.file}:${p.line}:${p.column}`;
}

function describeKind(symbol: SymbolEntry): string {
  if (symbol.kind === 'asset') return symbol.assetKind ?? 'asset';
  if (symbol.kind === 'enumMember') return 'enum member';
  if (symbol.kind === 'variable') {
    if (symbol.local) return 'local variable';
    if (symbol.static) return 'static variable';
    if (symbol.global) return 'global variable';
    if (symbol.owner.startsWith('obj:')) return 'instance variable';
    return 'struct member';
  }
  return symbol.kind;
}

/**
 * Parse `--in <file>[:line[:column]]`. (Splits from the end, so Windows
 * drive letters survive.)
 */
function parseIn(value: string) {
  const match = value.match(/^(.+?)(?::(\d+))?(?::(\d+))?$/)!;
  return {
    file: match[1],
    line: match[2] ? Number(match[2]) : undefined,
    column: match[3] ? Number(match[3]) : undefined,
  };
}

/** The project file id for a path given on the command line */
function fileIdOf(session: ProjectSession, file: string): string {
  const candidates = [
    path.resolve(session.project.dir, file),
    path.resolve(file),
  ];
  for (const candidate of candidates) {
    const id = session.fileIdOf(candidate);
    if (id) return id;
  }
  const exists = candidates.some((c) => existsSync(c));
  throw new CliError(
    exists
      ? `${file} is not one of the project's GML files.`
      : `${file} does not exist. Give a GML file's path, relative to the project.`,
  );
}

/** Find the symbol named `name` in a file (near a position, if given) */
function symbolInFile(
  session: ProjectSession,
  name: string,
  value: string,
): SymbolEntry {
  const target = parseIn(value);
  const fileId = fileIdOf(session, target.file);
  let range: { start: number; end: number } | undefined;
  if (target.line !== undefined) {
    const lines = session.analyzer.getFile(fileId)!.lines;
    const line = target.line - 1;
    if (line < 0 || line >= lines.lineCount) {
      throw new CliError(
        `${fileId} has ${lines.lineCount} lines: there is no line ${target.line}.`,
      );
    }
    const start = lines.offsetAt({
      line,
      character: target.column === undefined ? 0 : target.column - 1,
    });
    const end =
      target.column === undefined
        ? lines.offsetAt({ line, character: Number.MAX_SAFE_INTEGER })
        : start;
    range = { start, end };
  }
  const found = session.queries.renameCandidates(fileId, name, range);
  const at = `${fileId}${target.line ? `:${target.line}` : ''}${target.column ? `:${target.column}` : ''}`;
  if (!found.length) {
    throw new CliError(`There is no reference to "${name}" at ${at}.`);
  }
  const renamable = found.filter(
    (c): c is RenameCandidate & { symbol: SymbolEntry } => !c.blocker,
  );
  if (renamable.length === 1) return renamable[0].symbol;
  if (!renamable.length) throw new CliError(found[0].blocker!);
  const list = renamable.map((c) => {
    const def = c.symbol.def;
    return `  ${where(session, fileId, c.ref.start)}  ${describeKind(c.symbol)}${def ? ` (declared at ${where(session, def.file, def.start)})` : ''}`;
  });
  throw new CliError(
    [
      `"${name}" refers to more than one symbol at ${at}. Add the line (and column) of one of these to --in:`,
      ...list,
    ].join('\n'),
  );
}

/** Find a global symbol, or a member of one (`Owner.member`) */
function symbolByPath(session: ProjectSession, name: string): SymbolEntry {
  const found = session.queries.symbolByPath(name);
  if (found) return found;
  const [first] = name.split('.');
  const owner = name.includes('.')
    ? session.queries.symbolByPath(first)
    : undefined;
  if (owner) {
    throw new CliError(
      `${first} has no member named "${name.slice(first.length + 1)}". (To rename a local variable or parameter, use --in.)`,
    );
  }
  const lower = first.toLowerCase();
  const similar = session.queries
    .membersOf(ids.globalShape)
    .filter((g) => !g.native && g.name.toLowerCase().includes(lower))
    .map((g) => g.name)
    .sort((a, b) => a.length - b.length)
    .slice(0, 10);
  throw new CliError(
    `"${first}" is not an asset or global symbol in this project.${similar.length ? ` Similar: ${similar.join(', ')}.` : ''} (To rename a local variable or parameter, use --in.)`,
  );
}

function report(
  session: ProjectSession,
  base: Omit<RenameReport, 'files' | 'edits' | 'folder'>,
  result: RenameResult,
): RenameReport {
  // Paths after the rename (files in a renamed asset's folder move)
  const moved = (file: string) => {
    const folder = result.folder;
    if (!folder || base.dryRun || !file.startsWith(`${folder.from}/`)) {
      return file;
    }
    let rest = file.slice(folder.from.length + 1);
    if (rest.startsWith(`${base.name}.`)) {
      rest = `${base.newName}${rest.slice(base.name.length)}`;
    }
    return `${folder.to}/${rest}`;
  };
  const edits = result.edits
    .map((e: TextEdit) => position(session, e.file, e.start))
    .map((p) => ({ ...p, file: moved(p.file) }))
    .sort(
      (a, b) =>
        a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column,
    );
  return {
    ...base,
    folder: result.folder,
    files: [...new Set(edits.map((e) => e.file))],
    edits,
  };
}

const rename: Command = {
  name: 'rename',
  args: '<name> <newName>',
  summary:
    'Rename an asset or a symbol in code, and every reference to it, all at once.',
  description: [
    'What can be renamed:',
    '  - Assets (their files, references in other assets, and code that uses them)',
    '  - Functions, constructors, macros, enums and global variables, by name',
    '  - Members, as `Owner.member`: enum members (`Dir.up`), instance',
    '    variables (`o_player.hp`, including inherited ones) and struct',
    '    members (`Point.x`, for structs made by a constructor)',
    '  - Anything else, such as local variables and parameters, with',
    '    `--in <file>[:line[:column]]`: the symbol of that name used there',
    '',
    'Built-ins, and variables defined in the object editor, cannot be renamed.',
    'If the code has changed since it was analyzed, nothing is changed.',
    '',
    'Prints each edited reference as `file:line:column` (positions from before',
    'the rename).',
  ].join('\n'),
  options: {
    in: {
      type: 'string',
      placeholder: '<file>[:line[:column]]',
      description:
        'Rename the symbol with this name that is used in this GML file (project-relative), on this line.',
    },
    'dry-run': {
      type: 'boolean',
      description: 'List the edits without making them.',
    },
    ...jsonOption,
    ...projectOption,
    ...specOption,
  },
  examples: [
    'stitch rename o_enemy o_foe',
    'stitch rename take_damage apply_damage',
    'stitch rename o_player.hp health',
    'stitch rename i index --in scripts/Inventory/Inventory.gml:42',
  ],
  async run({ positionals, values }) {
    const [name, newName] = positionals;
    if (!name || !newName || positionals.length > 2) {
      throw new CliError('Give the name to rename, then the new name.');
    }
    const yypPath = await findProject({
      project: values.project as string | undefined,
    });
    const session = await ProjectSession.open(yypPath, {
      specs:
        (values.spec as string[] | undefined) ??
        (await findProjectSpecs(yypPath)),
    });
    try {
      const dryRun = !!values['dry-run'];
      let kind: string;
      let result: RenameResult;
      const asset =
        values.in || name.includes('.')
          ? undefined
          : session.project.getAsset(name);
      if (asset) {
        kind = asset.kind.replace(/s$/, '');
        result = await renameAsset(session, asset.name, newName, { dryRun });
      } else {
        const symbol = values.in
          ? symbolInFile(session, name, values.in as string)
          : symbolByPath(session, name);
        kind = describeKind(symbol);
        const [owner] = name.split('.');
        if (
          name.includes('.') &&
          symbol.owner.startsWith('obj:') &&
          symbol.owner !== ids.objectShape(owner)
        ) {
          console.error(
            `${symbol.name} is declared by ${symbol.owner.slice(4)}: renaming it there, and in every object that inherits it.`,
          );
        }
        result = await renameSymbol(session, symbol, newName, { dryRun });
      }
      const output = report(
        session,
        { kind, name: name.split('.').at(-1)!, newName, dryRun },
        result,
      );
      if (values.json) printJson(output);
      else {
        for (const e of output.edits) {
          console.log(`${e.file}:${e.line}:${e.column}`);
        }
      }
      const refs = `${output.edits.length} reference${output.edits.length === 1 ? '' : 's'} in ${output.files.length} file${output.files.length === 1 ? '' : 's'}`;
      const folder = output.folder
        ? `, moving ${output.folder.from} to ${output.folder.to}`
        : '';
      console.error(
        `${dryRun ? 'Would rename' : 'Renamed'} ${kind} "${output.name}" to "${newName}": ${refs}${folder}.`,
      );
    } catch (err) {
      if (err instanceof RenameError) throw new CliError(err.message);
      throw err;
    } finally {
      session.dispose();
    }
  },
};

export const renameCommand: Command = rename;
