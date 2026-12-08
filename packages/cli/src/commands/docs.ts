/**
 * `stitch docs ...`: look up GameMaker's built-in functions, variables,
 * constants, enums and structs.
 */
import { cliName } from '../cliName.ts';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  jsonOption,
  printJson,
  projectOption,
  specOption,
  type Command,
} from '../command.ts';
import { CliError, loadSpecs, type SpecOptions } from '../context.ts';
import {
  findReferenceEntries,
  formatEntryDetails,
  formatEntryLine,
  referenceEntries,
  referenceKinds,
  searchReference,
  type ReferenceEntry,
  type ReferenceKind,
} from '@bscotch/gml-parser';
import { renderReference } from '../referenceExport.ts';

async function loadEntries(values: SpecOptions) {
  const loaded = await loadSpecs(values);
  return { ...loaded, entries: referenceEntries(loaded.specs) };
}

function specValues(values: Record<string, unknown>): SpecOptions {
  return {
    project: values.project as string | undefined,
    spec: values.spec as string[] | undefined,
  };
}

const search: Command = {
  name: 'docs search',
  args: '[words...]',
  summary: 'Search the built-in functions, variables and constants.',
  description: [
    'Every word must appear in the name or description; names that match',
    'more closely come first. A query with `*` matches names instead (e.g.',
    "`array_*`). Uses the GmlSpec of the project's runtime, if it's",
    'installed, else the one bundled with Stitch. Deprecated built-ins are',
    'left out unless --deprecated is given.',
    '',
    'With --takes or --returns, only functions whose parameter or return',
    'types mention those types, and the words are optional. A type matches',
    'more specific ones (`Asset` matches `Asset.GMSprite`), ignores type',
    'arguments (`Array` matches `Array<Real>`), also matches the items of',
    'arrays, and can use `*` (e.g. `Id.Ds*`).',
  ].join('\n'),
  options: {
    takes: {
      type: 'string',
      multiple: true,
      placeholder: '<type>',
      description:
        'Only functions with a parameter of this type (repeatable: all must match).',
    },
    returns: {
      type: 'string',
      placeholder: '<type>',
      description: 'Only functions that return this type.',
    },
    kind: {
      type: 'string',
      multiple: true,
      placeholder: '<kind>',
      description: `Only this kind (repeatable): ${referenceKinds.join(', ')}.`,
    },
    deprecated: {
      type: 'boolean',
      description: 'Include deprecated built-ins.',
    },
    limit: {
      type: 'string',
      placeholder: '<n>',
      description: 'The most results to show (default 25, 0 for all).',
    },
    ...jsonOption,
    ...projectOption,
    ...specOption,
  },
  examples: [
    `${cliName} docs search sort array`,
    `${cliName} docs search "string_*"`,
    `${cliName} docs search --kind constant blend mode`,
    `${cliName} docs search --takes Array`,
    `${cliName} docs search --returns Asset.GMSprite`,
    `${cliName} docs search --takes "Id.Ds*" copy`,
  ],
  async run({ positionals, values }) {
    const query = positionals.join(' ');
    const takes = (values.takes as string[] | undefined) ?? [];
    const returns = values.returns as string | undefined;
    if (!query.trim() && !takes.length && !returns) {
      throw new CliError(
        'Give some words to search for, or types with --takes or --returns.',
      );
    }
    const kinds = (values.kind as string[] | undefined) ?? [];
    for (const kind of kinds) {
      if (!referenceKinds.includes(kind as ReferenceKind)) {
        throw new CliError(
          `Unknown kind "${kind}". Use one of: ${referenceKinds.join(', ')}`,
        );
      }
    }
    const limit = values.limit === undefined ? 25 : Number(values.limit);
    if (!Number.isInteger(limit) || limit < 0) {
      throw new CliError('--limit must be a whole number.');
    }
    const { entries } = await loadEntries(specValues(values));
    const results = searchReference(entries, query, {
      kinds: kinds as ReferenceKind[],
      includeDeprecated: !!values.deprecated,
      takes,
      returns,
    });
    const shown = limit ? results.slice(0, limit) : results;
    if (values.json) {
      printJson(shown);
    } else if (!shown.length) {
      console.error(
        query.trim() ? `No built-ins match "${query}".` : 'No built-ins match.',
      );
    } else {
      console.log(shown.map(formatEntryLine).join('\n'));
      if (shown.length < results.length) {
        console.error(
          `(${results.length - shown.length} more: use --limit to see them)`,
        );
      }
    }
    return results.length ? 0 : 1;
  },
};

const show: Command = {
  name: 'docs show',
  args: '<names...>',
  summary: 'Show the full documentation of built-ins, by name.',
  options: { ...jsonOption, ...projectOption, ...specOption },
  examples: [`${cliName} docs show array_sort instance_create_layer`],
  async run({ positionals, values }) {
    if (!positionals.length) throw new CliError('Give the names to show.');
    const { entries } = await loadEntries(specValues(values));
    const found: ReferenceEntry[] = [];
    const missing: string[] = [];
    const sections: string[] = [];
    for (const name of positionals) {
      const matches = findReferenceEntries(entries, name);
      if (matches.length) {
        found.push(...matches);
        sections.push(...matches.map(formatEntryDetails));
        continue;
      }
      missing.push(name);
      const similar = searchReference(entries, name.replace(/_/g, ' '), {
        includeDeprecated: true,
        limit: 5,
      });
      sections.push(
        `"${name}" is not a built-in.${
          similar.length
            ? ` Similar: ${similar.map((e) => e.name).join(', ')}`
            : ''
        }`,
      );
    }
    if (values.json) printJson(found);
    else console.log(sections.join('\n\n---\n\n'));
    return missing.length ? 1 : 0;
  },
};

/** Files made by `docs export`, which are replaced on each export */
const exportedFiles = [
  'index.md',
  'variables.md',
  'constants.md',
  'enums.md',
  'structs.md',
  'deprecated.md',
];

const exportCommand: Command = {
  name: 'docs export',
  args: '<folder>',
  summary: 'Write the built-in reference to a folder of Markdown files.',
  description: [
    'One line per built-in, grouped into files by name prefix (functions)',
    'or type (constants), with an index.md. Handy for browsing, for',
    'searching with grep, or as a reference for AI coding assistants.',
    'Files from an earlier export are replaced.',
  ].join('\n'),
  options: { ...projectOption, ...specOption },
  examples: [`${cliName} docs export docs/gml-reference`],
  async run({ positionals, values }) {
    const [dir] = positionals;
    if (!dir) throw new CliError('Give the folder to export to.');
    const { entries, source } = await loadEntries(specValues(values));
    const files = renderReference(entries, { source });
    const outDir = path.resolve(dir);

    // Clear out an earlier export
    const functionsDir = path.join(outDir, 'functions');
    const oldFunctionFiles = await fs.readdir(functionsDir).catch(() => []);
    await Promise.all([
      ...oldFunctionFiles
        .filter((f) => f.endsWith('.md'))
        .map((f) => fs.rm(path.join(functionsDir, f))),
      ...exportedFiles.map((f) => fs.rm(path.join(outDir, f), { force: true })),
    ]);

    for (const [file, content] of files) {
      const target = path.join(outDir, ...file.split('/'));
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, content);
    }
    console.error(`Wrote ${files.size} files to ${outDir}, from ${source}.`);
  },
};

export const docsCommands: Command[] = [search, show, exportCommand];
