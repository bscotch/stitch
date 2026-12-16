/**
 * Commands that inspect and change a project's assets: `stitch symbol`,
 * `stitch assets`, `stitch events`, `stitch create ...` and
 * `stitch object ...`. (See `organize.ts` for deleting and moving assets.)
 */
import { cliName } from '../cliName.ts';
import {
  GameMakerProjectError,
  objectEvents,
  parseObjectEvent,
  type Asset,
  type AssetKind,
  type GameMakerProject,
} from '@bscotch/gamemaker-project';
import { ProjectSession } from '@bscotch/gml-language-server';
import {
  formatUnion,
  ids,
  type Location,
  type SymbolEntry,
} from '@bscotch/gml-parser';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  jsonOption,
  printJson,
  projectOption,
  specOption,
  type Command,
  type Options,
} from '../command.ts';
import {
  CliError,
  findProject,
  findProjectSpecs,
  openProject,
} from '../context.ts';

export const projectValue = (values: Record<string, unknown>) => ({
  project: values.project as string | undefined,
});

/** A project-relative POSIX path */
export function rel(project: GameMakerProject, file: string): string {
  return path.relative(project.dir, file).split(path.sep).join('/');
}

//#region symbol

interface SymbolReport {
  name: string;
  kind: string;
  builtIn: boolean;
  declarations: string[];
  description: string[];
  /** `file:line` */
  definedAt?: string;
  references: number;
  /** Where it's referenced (with `--refs`) */
  refs?: RefReport[];
  object?: ObjectReport;
  members?: MemberReport[];
}

interface RefReport {
  /** Project-relative */
  file: string;
  /** 1-based. Absent for references in `.yy` files. */
  line?: number;
  column?: number;
  /** The trimmed source line */
  text?: string;
  /** This is the symbol's declaration */
  declaration?: boolean;
  /** Assigns to the symbol */
  write?: boolean;
  /** A `self` or `other` that refers to the symbol */
  keyword?: boolean;
}

interface MemberReport {
  name: string;
  type: string;
  static?: boolean;
  /** For object variables, the object that declares it */
  declaredBy?: string;
  definedAt?: string;
}

interface ObjectReport {
  /** Nearest first */
  ancestors: string[];
  children: string[];
  sprite?: string;
  events: { event: string; label: string; file: string }[];
  variables: MemberReport[];
}

export function locate(session: ProjectSession, loc: Location | undefined) {
  if (!loc) return undefined;
  const lines = session.analyzer.getFile(loc.file)?.lines;
  // (Variables defined in the object editor are declared in yy files)
  if (!lines) return loc.file;
  return `${loc.file}:${lines.positionAt(loc.start).line + 1}`;
}

/** The 1-based line and column of an offset in a project GML file */
export function locatePosition(
  session: ProjectSession,
  file: string,
  offset: number,
) {
  const lines = session.analyzer.getFile(file)?.lines;
  const pos = lines?.positionAt(offset) ?? { line: 0, character: 0 };
  return { file, line: pos.line + 1, column: pos.character + 1 };
}

/** `file:line:column` (1-based) of an offset in a project GML file */
export function locateString(
  session: ProjectSession,
  file: string,
  offset: number,
) {
  const p = locatePosition(session, file, offset);
  return `${p.file}:${p.line}:${p.column}`;
}

/** Every reference to a symbol, in file then offset order */
function referenceReports(
  session: ProjectSession,
  symbol: SymbolEntry,
): RefReport[] {
  const refs = [...session.queries.referencesTo(symbol.id)].sort(
    (a, b) => a.file.localeCompare(b.file) || a.start - b.start,
  );
  return refs.map((ref) => {
    const report: RefReport = { file: ref.file };
    const parsed = session.analyzer.getFile(ref.file);
    if (parsed) {
      const pos = parsed.lines.positionAt(ref.start);
      report.line = pos.line + 1;
      report.column = pos.character + 1;
      const lineStart = parsed.lines.offsetAt({ line: pos.line, character: 0 });
      const lineEnd = parsed.text.indexOf('\n', lineStart);
      report.text = parsed.text
        .slice(lineStart, lineEnd < 0 ? undefined : lineEnd)
        .trim();
    }
    if (symbol.def?.file === ref.file && symbol.def.start === ref.start) {
      report.declaration = true;
    }
    // (The project-wide index doesn't keep whether a reference writes)
    const local = session.analyzer
      .getAnalysis(ref.file)
      ?.refs.find((r) => r.start === ref.start && r.symbol === symbol.id);
    if (local?.write) report.write = true;
    if (ref.keyword) report.keyword = true;
    return report;
  });
}

function formatRef(ref: RefReport): string {
  if (ref.line === undefined) return ref.file;
  const flags = [
    ref.declaration && 'declaration',
    ref.write && !ref.declaration && 'write',
    ref.keyword && 'keyword',
  ].filter(Boolean);
  return `${ref.file}:${ref.line}:${ref.column}  ${ref.text}${flags.length ? `  [${flags.join(', ')}]` : ''}`;
}

/**
 * The name to show for a symbol: members are given as `Owner.member`.
 * (An inherited member's owner is the object that declares it.)
 */
function displayName(session: ProjectSession, symbol: SymbolEntry): string {
  const owner = symbol.owner;
  if (!owner || owner === ids.globalShape || symbol.local) return symbol.name;
  const ownerName =
    owner.match(/^(?:obj|struct|enum):(.+)$/)?.[1] ??
    session.analyzer.table.getShape(owner)?.name;
  return ownerName ? `${ownerName}.${symbol.name}` : symbol.name;
}

function memberReports(
  session: ProjectSession,
  members: SymbolEntry[],
): MemberReport[] {
  return members
    .filter((m) => !m.native && m.kind !== 'parameter')
    .map((m) => ({
      name: m.name,
      type: m.type.length ? formatUnion(m.type) : 'Any',
      static: m.static || undefined,
      declaredBy: m.owner.startsWith('obj:')
        ? m.owner.slice('obj:'.length)
        : undefined,
      definedAt: locate(session, m.def),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * An object's variables, including inherited ones. (Walks the ancestors
 * explicitly: objects without code have no shape to inherit through.)
 */
function objectVariables(
  session: ProjectSession,
  asset: Asset,
): MemberReport[] {
  const seen = new Map<string, SymbolEntry>();
  for (const object of [asset, ...session.project.getAncestors(asset)]) {
    for (const member of session.queries.membersOf(
      ids.objectShape(object.name),
    )) {
      if (!seen.has(member.name)) seen.set(member.name, member);
    }
  }
  return memberReports(session, [...seen.values()]);
}

function describeSymbol(
  session: ProjectSession,
  symbol: SymbolEntry,
  options: { refs?: boolean } = {},
): SymbolReport {
  const queries = session.queries;
  const { code, text } = queries.describe(symbol);
  const report: SymbolReport = {
    name: displayName(session, symbol),
    kind:
      symbol.kind === 'asset' ? `${symbol.assetKind ?? 'asset'}` : symbol.kind,
    builtIn: !!symbol.native,
    declarations: code,
    description: text,
    definedAt: locate(session, symbol.def),
    references: queries.referencesTo(symbol.id).length,
  };
  if (options.refs) report.refs = referenceReports(session, symbol);
  const project = session.project;
  if (symbol.kind === 'asset' && symbol.assetKind === 'objects') {
    const asset = project.getAsset(symbol.name);
    if (asset) {
      report.definedAt = rel(project, asset.yyPath);
      report.object = {
        ancestors: project.getAncestors(asset).map((a) => a.name),
        children: project
          .getChildren(asset)
          .map((a) => a.name)
          .sort(),
        sprite: asset.spriteName,
        events: asset.listEvents().map((e) => ({
          event: e.event.name,
          label: e.event.label,
          file: rel(project, e.file),
        })),
        variables: objectVariables(session, asset),
      };
    }
  } else if (symbol.kind === 'asset') {
    const asset = project.getAsset(symbol.name);
    if (asset) report.definedAt = rel(project, asset.yyPath);
  }
  if (symbol.kind === 'constructor') {
    const fn = session.analyzer.table.getFunction(symbol.fn);
    if (fn?.constructs) {
      report.members = memberReports(session, queries.membersOf(fn.constructs));
    }
  }
  return report;
}

function formatSymbolReport(report: SymbolReport): string {
  const lines = [
    `${report.name} (${report.builtIn ? 'built-in ' : ''}${report.kind})`,
  ];
  for (const code of report.declarations) lines.push(`  ${code}`);
  if (report.definedAt) lines.push(`  Defined at: ${report.definedAt}`);
  if (report.refs) {
    lines.push(`  References (${report.refs.length}):`);
    for (const ref of report.refs) lines.push(`    ${formatRef(ref)}`);
  } else if (!report.builtIn) {
    lines.push(`  References: ${report.references}`);
  }
  const object = report.object;
  if (object) {
    lines.push(
      `  Parent: ${object.ancestors.length ? object.ancestors.join(' → ') : '(none)'}`,
    );
    if (object.children.length) {
      lines.push(`  Children: ${object.children.join(', ')}`);
    }
    if (object.sprite) lines.push(`  Sprite: ${object.sprite}`);
    lines.push('  Events:');
    for (const e of object.events) {
      lines.push(`    ${e.label} (${e.event}): ${e.file}`);
    }
    if (!object.events.length) lines.push('    (none)');
  }
  const members = object?.variables ?? report.members;
  if (members) {
    lines.push(object ? '  Variables (including inherited):' : '  Members:');
    for (const m of members) {
      const where = [m.declaredBy, m.definedAt].filter(Boolean).join(', ');
      lines.push(
        `    ${m.static ? 'static ' : ''}${m.name}: ${m.type}${where ? `  (${where})` : ''}`,
      );
    }
    if (!members.length) lines.push('    (none)');
  }
  for (const text of report.description) {
    lines.push('', ...text.split('\n').map((l) => (l ? `  ${l}` : '')));
  }
  return lines.join('\n');
}

const symbol: Command = {
  name: 'symbol',
  args: '<names...>',
  summary:
    'Describe global symbols (functions, constructors, macros, enums, assets and built-ins), or their members (`Owner.member`).',
  description: [
    'Shows signatures, types, docs, where each is defined, and how often',
    "it's referenced. For objects: their parents, children, events (with",
    'their files), and instance variables, including inherited ones. For',
    'constructors: the members of the structs they create.',
    '',
    'With --refs, lists every reference as file:line:column (1-based),',
    'with the line of code, marking the declaration and assignments.',
  ].join('\n'),
  options: {
    refs: {
      type: 'boolean',
      description: 'List where each symbol is referenced',
    },
    ...jsonOption,
    ...projectOption,
    ...specOption,
  },
  examples: [
    `${cliName} symbol o_player`,
    `${cliName} symbol Inventory array_push`,
    `${cliName} symbol o_player.hp Direction.up`,
    `${cliName} symbol o_player.hp --refs`,
    `${cliName} symbol scr_damage --refs --json`,
  ],
  async run({ positionals, values }) {
    if (!positionals.length) throw new CliError('Give the names to describe.');
    const yypPath = await findProject(projectValue(values));
    const session = await ProjectSession.open(yypPath, {
      specs:
        (values.spec as string[] | undefined) ??
        (await findProjectSpecs(yypPath)),
    });
    try {
      const globals = session.queries.membersOf(ids.globalShape);
      const byName = new Map<string, SymbolEntry>();
      for (const g of globals) byName.set(g.name, g);
      const byLowerName = new Map(
        globals.map((g) => [g.name.toLowerCase(), g]),
      );
      const reports: SymbolReport[] = [];
      const sections: string[] = [];
      let missing = 0;
      for (const name of positionals) {
        const found =
          byName.get(name) ??
          byLowerName.get(name.toLowerCase()) ??
          (name.includes('.') ? session.queries.symbolByPath(name) : undefined);
        if (found) {
          const report = describeSymbol(session, found, {
            refs: !!values.refs,
          });
          reports.push(report);
          sections.push(formatSymbolReport(report));
          continue;
        }
        missing++;
        const lower = name.toLowerCase();
        const similar = globals
          .filter((g) => g.name.toLowerCase().includes(lower))
          .map((g) => g.name)
          .sort((a, b) => a.length - b.length)
          .slice(0, 10);
        sections.push(
          `"${name}" is not a global symbol in this project.${similar.length ? ` Similar: ${similar.join(', ')}` : ''}`,
        );
      }
      if (values.json) printJson(reports);
      else console.log(sections.join('\n\n'));
      return missing ? 1 : 0;
    } finally {
      session.dispose();
    }
  },
};

//#endregion

//#region assets and events

const assetKinds = [
  'animcurves',
  'extensions',
  'fonts',
  'notes',
  'objects',
  'particles',
  'paths',
  'rooms',
  'scripts',
  'sequences',
  'shaders',
  'sounds',
  'sprites',
  'tilesets',
  'timelines',
] as const;

const assets: Command = {
  name: 'assets',
  summary: "List the project's assets.",
  options: {
    kind: {
      type: 'string',
      placeholder: '<kind>',
      description: `Only this kind: ${assetKinds.join(', ')}.`,
    },
    folder: {
      type: 'string',
      placeholder: '<path>',
      description:
        'Only assets in this asset-tree folder (e.g. Gameplay/Enemies).',
    },
    ...jsonOption,
    ...projectOption,
  },
  examples: [
    `${cliName} assets --kind objects`,
    `${cliName} assets --folder UI`,
  ],
  async run({ values }) {
    const project = await openProject(projectValue(values));
    let list: Asset[] = project.listAssets(
      values.kind as AssetKind | undefined,
    );
    if (values.folder) {
      list = list.filter((a) => a.isInFolder(values.folder as string));
    }
    list.sort(
      (a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name),
    );
    const rows = list.map((a) => ({
      name: a.name,
      kind: a.kind,
      folder: a.folder,
      yy: rel(project, a.yyPath),
    }));
    if (values.json) printJson(rows);
    else {
      for (const r of rows) console.log(`${r.kind}\t${r.name}\t${r.folder}`);
    }
  },
};

const events: Command = {
  name: 'events',
  summary: 'List the object events, with their labels and file names.',
  description:
    'Collision events are named after the other object: `Collision_<object>`.',
  options: { ...jsonOption },
  run({ values }) {
    if (values.json) {
      printJson(objectEvents);
      return Promise.resolve();
    }
    const width = Math.max(...objectEvents.map((e) => e.label.length));
    for (const e of objectEvents) {
      console.log(`${e.label.padEnd(width)}  ${e.name}.gml`);
    }
    console.log(
      `${'Collision (<object>)'.padEnd(width)}  Collision_<object>.gml`,
    );
    return Promise.resolve();
  },
};

//#endregion

//#region Changing assets

function reportCreated(
  project: GameMakerProject,
  json: unknown,
  created: { asset?: string; files: string[]; folders?: string[] },
) {
  if (json) {
    printJson({
      asset: created.asset,
      files: created.files.map((f) => rel(project, f)),
      ...(created.folders ? { createdFolders: created.folders } : {}),
    });
    return;
  }
  // (On stderr, so stdout stays a list of files)
  for (const folder of created.folders ?? []) {
    console.error(`Created folder: ${folder}`);
  }
  for (const file of created.files) console.log(rel(project, file));
}

const newFolderOption: Options = {
  'new-folder': {
    type: 'boolean',
    description:
      'Create a new top-level folder even if the path looks like it was meant to be in an existing folder.',
  },
};

/**
 * Create an asset, as asked for by a `create` command, and report it. Its
 * path is refused if it would make a new top-level folder that was probably
 * meant to be an existing folder (unless --new-folder is given).
 */
async function createAsset(
  values: Record<string, unknown>,
  assetPath: string,
  create: (
    project: GameMakerProject,
  ) => Promise<{ asset: Asset; files?: string[] }>,
): Promise<void> {
  await changeProject(values, async (project) => {
    const parts = assetPath.split(/[/\\]+/).filter(Boolean);
    const [name, folder] = [parts.at(-1), parts.slice(0, -1)];
    const suggestions = values['new-folder']
      ? []
      : project.suggestFolders(folder);
    if (suggestions.length) {
      const paths = suggestions.map((f) => `${f}/${name}`);
      throw new CliError(
        `There's no top-level "${folder[0]}" folder, so this would create one. Did you mean ${paths.length > 1 ? `one of: ${paths.join(', ')}` : paths[0]}? (Asset paths start at the top of the asset tree. To create the new top-level folder anyway, use --new-folder.)`,
      );
    }
    const before = new Set(project.folders);
    const { asset, files } = await create(project);
    reportCreated(project, values.json, {
      asset: asset.name,
      files: files ?? (await assetFiles(asset)),
      folders: project.folders.filter((f) => !before.has(f)),
    });
  });
}

export async function changeProject<T>(
  values: Record<string, unknown>,
  change: (project: GameMakerProject) => Promise<T>,
): Promise<T> {
  const project = await openProject(projectValue(values));
  try {
    return await change(project);
  } catch (err) {
    // Problems with the request (unknown asset, invalid name, ...)
    if (err instanceof GameMakerProjectError) throw new CliError(err.message);
    throw err;
  }
}

const createScript: Command = {
  name: 'create script',
  args: '<asset path>',
  summary: 'Create a script asset, and print its GML file.',
  description:
    'The asset path is the folder in the asset tree, from the top, then the name: `Folder/Sub/scr_name`. Missing folders are created.',
  options: { ...newFolderOption, ...jsonOption, ...projectOption },
  examples: [`${cliName} create script Systems/Inventory/Inventory`],
  async run({ positionals, values }) {
    const [assetPath] = positionals;
    if (!assetPath) throw new CliError('Give the asset path of the script.');
    await createAsset(values, assetPath, async (project) => {
      const asset = await project.createScript(assetPath);
      return { asset, files: [...asset.gmlFiles] };
    });
  },
};

const createObject: Command = {
  name: 'create object',
  args: '<asset path>',
  summary: 'Create an object asset, and print its event files.',
  description:
    'The asset path is the folder in the asset tree, from the top, then the name: `Folder/Sub/o_name`. Missing folders are created. Objects get a Create event, plus any given with --event.',
  options: {
    parent: {
      type: 'string',
      placeholder: '<object>',
      description: 'The parent object.',
    },
    sprite: {
      type: 'string',
      placeholder: '<sprite>',
      description: "The object's sprite.",
    },
    event: {
      type: 'string',
      multiple: true,
      placeholder: '<event>',
      description: `Another event to add, by label (\`Step\`, \`Clean Up\`) or file name (\`Step_0\`) (repeatable). Labels ignore case, spaces and punctuation. See \`${cliName} events\`.`,
    },
    ...newFolderOption,
    ...jsonOption,
    ...projectOption,
  },
  examples: [
    `${cliName} create object Enemies/o_bat --parent o_enemy --event Step --event "Draw GUI"`,
  ],
  async run({ positionals, values }) {
    const [assetPath] = positionals;
    if (!assetPath) throw new CliError('Give the asset path of the object.');
    await createAsset(values, assetPath, async (project) => {
      // Check the events first, so a typo doesn't leave a half-made object
      const events = ((values.event as string[] | undefined) ?? []).map(
        parseObjectEvent,
      );
      const asset = await project.createObject(assetPath, {
        parent: values.parent as string | undefined,
        sprite: values.sprite as string | undefined,
      });
      for (const event of events) {
        await project.createObjectEvent(asset, event);
      }
      return { asset, files: asset.listEvents().map((e) => e.file) };
    });
  },
};

/** Every file in an asset's folder, its yy file first */
async function assetFiles(asset: Asset): Promise<string[]> {
  const entries = await fs.readdir(asset.dir, {
    recursive: true,
    withFileTypes: true,
  });
  const files = entries
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath, e.name))
    .sort();
  return [
    asset.yyPath,
    ...files.filter((f) => path.resolve(f) !== path.resolve(asset.yyPath)),
  ];
}

const assetPathDescription =
  'The asset path is the folder in the asset tree, from the top, then the name: `Folder/Sub/name`. Missing folders are created.';

/** A command that creates an asset from a file, e.g. `create sprite` */
function createFromFile(
  kind: 'sprite' | 'sound',
  fileDescription: string,
  example: string,
  create: (
    project: GameMakerProject,
    assetPath: string,
    file: string,
  ) => Promise<Asset>,
): Command {
  return {
    name: `create ${kind}`,
    args: '<asset path>',
    summary: `Create a ${kind} asset from ${fileDescription}, and print its files.`,
    description: assetPathDescription,
    options: {
      from: {
        type: 'string',
        placeholder: '<file>',
        description: `The ${fileDescription} (relative to the working directory).`,
      },
      ...newFolderOption,
      ...jsonOption,
      ...projectOption,
    },
    examples: [example],
    async run({ positionals, values }) {
      const [assetPath] = positionals;
      if (!assetPath) throw new CliError(`Give the asset path of the ${kind}.`);
      if (!values.from) throw new CliError(`Give the file to use with --from.`);
      const file = path.resolve(values.from as string);
      if (!existsSync(file))
        throw new CliError(`${values.from} does not exist.`);
      await createAsset(values, assetPath, async (project) => ({
        asset: await create(project, assetPath, file),
      }));
    },
  };
}

const createSprite = createFromFile(
  'sprite',
  'a PNG image',
  `${cliName} create sprite Enemies/sp_bat --from art/bat.png`,
  (project, assetPath, file) => project.createSprite(assetPath, file),
);

const createSound = createFromFile(
  'sound',
  'an audio file',
  `${cliName} create sound Audio/snd_jump --from audio/jump.wav`,
  (project, assetPath, file) => project.createSound(assetPath, file),
);

const createRoom: Command = {
  name: 'create room',
  args: '<asset path>',
  summary:
    'Create an empty room (last in the room order), and print its files.',
  description: `${assetPathDescription} Rooms get a Background layer, plus an Instances layer for any objects given with --instance. Use \`${cliName} room add-instance\` to place instances elsewhere, or on other layers.`,
  options: {
    instance: {
      type: 'string',
      multiple: true,
      placeholder: '<object>',
      description:
        'An object to put an instance of in the room, at (0, 0) (repeatable).',
    },
    ...newFolderOption,
    ...jsonOption,
    ...projectOption,
  },
  examples: [
    `${cliName} create room Levels/rm_level_2`,
    `${cliName} create room rm_init --instance o_game_controller`,
  ],
  async run({ positionals, values }) {
    const [assetPath] = positionals;
    if (!assetPath) throw new CliError('Give the asset path of the room.');
    const objects = (values.instance as string[] | undefined) ?? [];
    await createAsset(values, assetPath, async (project) => {
      // Check the objects first, so a typo doesn't leave a half-made room
      for (const object of objects) project.requireAsset(object, 'objects');
      const asset = await project.createRoom(assetPath);
      for (const object of objects) {
        await project.addRoomInstance(asset, object);
      }
      return { asset };
    });
  },
};

const createShader: Command = {
  name: 'create shader',
  args: '<asset path>',
  summary:
    "Create a shader with GameMaker's default (pass-through) vertex and fragment shaders, and print its files.",
  description: assetPathDescription,
  options: { ...newFolderOption, ...jsonOption, ...projectOption },
  examples: [`${cliName} create shader Shaders/sh_outline`],
  async run({ positionals, values }) {
    const [assetPath] = positionals;
    if (!assetPath) throw new CliError('Give the asset path of the shader.');
    await createAsset(values, assetPath, async (project) => ({
      asset: await project.createShader(assetPath),
    }));
  },
};

const addEvent: Command = {
  name: 'object add-event',
  args: '<object> <events...>',
  summary: 'Add events to an object, and print their files.',
  description: `Events are given by label (\`Step\`, \`Draw GUI\`, \`Alarm 0\`, \`Collision (o_wall)\`) or file name (\`Step_0\`, \`Collision_o_wall\`). Labels ignore case, spaces and punctuation. See \`${cliName} events\`. Events the object already has are left as they are.`,
  options: { ...jsonOption, ...projectOption },
  examples: [`${cliName} object add-event o_player Step "Draw GUI"`],
  async run({ positionals, values }) {
    const [object, ...eventNames] = positionals;
    if (!object || !eventNames.length) {
      throw new CliError('Give the object, then the events to add.');
    }
    await changeProject(values, async (project) => {
      const files: string[] = [];
      for (const event of eventNames) {
        files.push(await project.createObjectEvent(object, event));
      }
      reportCreated(project, values.json, { asset: object, files });
    });
  },
};

const setParent: Command = {
  name: 'object set-parent',
  args: '<object> [<parent>]',
  summary: "Set an object's parent (or remove it, if no parent is given).",
  options: { ...projectOption },
  examples: [`${cliName} object set-parent o_bat o_enemy`],
  async run({ positionals, values }) {
    const [object, parent] = positionals;
    if (!object) throw new CliError('Give the object.');
    await changeProject(values, (project) =>
      project.setObjectParent(object, parent),
    );
  },
};

const removeEvent: Command = {
  name: 'object remove-event',
  args: '<object> <events...>',
  summary: 'Remove events from an object, deleting their files.',
  description: `Events are given by label (\`Step\`, \`Draw GUI\`, \`Collision (o_wall)\`) or file name (\`Step_0\`, \`Collision_o_wall\`). Labels ignore case, spaces and punctuation. See \`${cliName} events\`.`,
  options: { ...projectOption },
  examples: [`${cliName} object remove-event o_player "Alarm 0" Draw_64`],
  async run({ positionals, values }) {
    const [object, ...eventNames] = positionals;
    if (!object || !eventNames.length) {
      throw new CliError('Give the object, then the events to remove.');
    }
    await changeProject(values, async (project) => {
      const asset = project.requireAsset(object, 'objects');
      for (const event of eventNames) {
        const before = asset.listEvents().length;
        await project.deleteObjectEvent(asset, event);
        if (asset.listEvents().length === before) {
          const events = asset.listEvents().map((e) => e.event.label);
          throw new CliError(
            `${asset.name} has no "${event}" event. Its events: ${events.join(', ') || '(none)'}.`,
          );
        }
      }
    });
  },
};

const setSprite: Command = {
  name: 'object set-sprite',
  args: '<object> [<sprite>]',
  summary: "Set an object's sprite (or remove it, if no sprite is given).",
  options: { ...projectOption },
  examples: [`${cliName} object set-sprite o_bat sp_bat`],
  async run({ positionals, values }) {
    const [object, sprite] = positionals;
    if (!object) throw new CliError('Give the object.');
    await changeProject(values, (project) =>
      project.setObjectSprite(object, sprite),
    );
  },
};

/** A number given as an option value */
function numberOption(values: Record<string, unknown>, name: string) {
  const value = values[name];
  if (value === undefined) return undefined;
  const number = Number(value);
  if (value === '' || !Number.isFinite(number)) {
    throw new CliError(`--${name} must be a number, not "${value}".`);
  }
  return number;
}

const addInstance: Command = {
  name: 'room add-instance',
  args: '<room> <object>',
  summary:
    "Put an instance of an object in a room (last in the room's instance creation order), and print its ID.",
  description:
    "The instance goes on the room's first instance layer, or the layer given with --layer. A missing layer is created above the room's other layers. With --creation-code, the instance gets an empty creation code file, whose path is printed after the ID.",
  options: {
    layer: {
      type: 'string',
      placeholder: '<layer>',
      description: 'The instance layer to put it on.',
    },
    x: {
      type: 'string',
      placeholder: '<x>',
      description: 'Default: 0. For a negative value, use `--x=-16`.',
    },
    y: {
      type: 'string',
      placeholder: '<y>',
      description: 'Default: 0. For a negative value, use `--y=-16`.',
    },
    'creation-code': {
      type: 'boolean',
      description: 'Give the instance a creation code file.',
    },
    ...jsonOption,
    ...projectOption,
  },
  examples: [
    `${cliName} room add-instance rm_init o_game_controller`,
    `${cliName} room add-instance rm_level_1 o_door --layer Doors --x 320 --y 128 --creation-code`,
  ],
  async run({ positionals, values }) {
    const [room, object] = positionals;
    if (!room || !object) throw new CliError('Give the room, then the object.');
    const x = numberOption(values, 'x');
    const y = numberOption(values, 'y');
    await changeProject(values, async (project) => {
      const asset = project.requireAsset(room, 'rooms');
      const id = await project.addRoomInstance(asset, object, {
        x,
        y,
        layer: values.layer as string | undefined,
        creationCode: values['creation-code'] ? '' : undefined,
      });
      const instance = asset.roomInstances.find((i) => i.instanceId === id)!;
      const file =
        instance.creationCodeFile && rel(project, instance.creationCodeFile);
      if (values.json) {
        printJson({
          room: asset.name,
          instance: id,
          object: instance.objectName,
          layer: instance.layerName,
          x: instance.x,
          y: instance.y,
          creationCodeFile: file,
        });
        return;
      }
      console.log(id);
      if (file) console.log(file);
    });
  },
};

//#endregion

export const projectCommands: Command[] = [
  symbol,
  assets,
  events,
  createScript,
  createObject,
  createSprite,
  createSound,
  createRoom,
  createShader,
  addEvent,
  removeEvent,
  setParent,
  setSprite,
  addInstance,
];
