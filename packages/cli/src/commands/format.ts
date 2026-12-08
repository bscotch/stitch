/**
 * `stitch format`: format GML files with `@bscotch/gml-formatter`.
 */
import { cliName } from '../cliName.ts';
import { formatGml, GmlFormatError } from '@bscotch/gml-formatter';
import { listSourceFiles } from '@bscotch/gml-parser';
import {
  formatPresets,
  loadStitchConfig,
  type FormatPreset,
} from '@bscotch/stitch-config';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  jsonOption,
  printJson,
  projectOption,
  type Command,
} from '../command.ts';
import {
  CliError,
  openProject,
  tryFindProject,
  type ProjectOptions,
} from '../context.ts';
import { gmlFileFilter } from '../filters.ts';

/** Whether a path is an existing .gml file */
async function isGmlFile(file: string): Promise<boolean> {
  if (!file.toLowerCase().endsWith('.gml')) return false;
  const stat = await fs.stat(file).catch(() => undefined);
  return !!stat?.isFile();
}

/**
 * The files to format: paths to .gml files are taken as they are (they don't
 * need to be in a project), and anything else is looked up in the project.
 */
async function filesToFormat(
  filters: string[],
  projectOptions: ProjectOptions,
): Promise<string[]> {
  const files: string[] = [];
  const projectFilters: string[] = [];
  for (const filter of filters) {
    if (await isGmlFile(filter)) files.push(path.resolve(filter));
    else projectFilters.push(filter);
  }
  if (filters.length && !projectFilters.length) return files;
  const project = await openProject(projectOptions);
  const projectFiles = listSourceFiles(project).map((f) => ({
    path: path.join(project.dir, f.id),
    asset: f.asset,
  }));
  const include = projectFilters.length
    ? gmlFileFilter(project, projectFiles, projectFilters)
    : () => true;
  files.push(...projectFiles.filter(include).map((f) => f.path));
  // A file can be asked for more than once (e.g. by asset and by group)
  const seen = new Set<string>();
  return files.filter((f) => {
    const key = f.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export interface FormatFileResult {
  file: string;
  status: 'changed' | 'unchanged' | 'error';
  error?: string;
}

export const formatCommand: Command = {
  name: 'format',
  args: '[assets, groups or files...]',
  summary: 'Format GML files.',
  description: [
    'Formats the GML files of the given assets and asset-tree groups (including',
    "their subgroups), and the given .gml files (default: all of the project's",
    'GML files). Files with syntax errors are left alone and reported.',
    'With --check, nothing is written: exits with 1 if any file would change.',
  ].join('\n'),
  options: {
    check: {
      type: 'boolean',
      description: "Only check whether files are formatted; don't change them.",
    },
    preset: {
      type: 'string',
      placeholder: '<name>',
      description: `The style preset: ${formatPresets.join(' or ')}. (Default: the Stitch config's format.preset.)`,
    },
    ...jsonOption,
    ...projectOption,
  },
  examples: [
    `${cliName} format`,
    `${cliName} format o_player`,
    `${cliName} format --check Gameplay/Inventory`,
    `${cliName} format path/to/file.gml`,
  ],
  async run({ positionals, values }) {
    const projectOptions = { project: values.project as string | undefined };
    const yyp = await tryFindProject(projectOptions);
    const { config } = await loadStitchConfig({
      projectDir: yyp && path.dirname(yyp),
    });
    const preset = (values.preset ?? config.format.preset) as FormatPreset;
    if (!formatPresets.includes(preset)) {
      throw new CliError(
        `Unknown preset "${preset}". Use one of: ${formatPresets.join(', ')}`,
      );
    }
    const files = await filesToFormat(positionals, projectOptions);
    const results: FormatFileResult[] = [];
    for (const file of files) {
      const text = await fs.readFile(file, 'utf8');
      try {
        const formatted = formatGml(text, { preset });
        if (formatted.changed && !values.check) {
          await fs.writeFile(file, formatted.text);
        }
        results.push({
          file,
          status: formatted.changed ? 'changed' : 'unchanged',
        });
      } catch (err) {
        if (!(err instanceof GmlFormatError)) throw err;
        results.push({ file, status: 'error', error: err.message });
      }
    }
    const changed = results.filter((r) => r.status === 'changed');
    const errors = results.filter((r) => r.status === 'error');
    const rel = (f: string) => path.relative(process.cwd(), f) || f;
    if (values.json) {
      printJson(results.map((r) => ({ ...r, file: rel(r.file) })));
    } else {
      for (const r of changed) {
        console.log(
          `${values.check ? 'Not formatted' : 'Formatted'}: ${rel(r.file)}`,
        );
      }
      for (const r of errors)
        console.error(`Skipped ${rel(r.file)}: ${r.error}`);
      console.error(
        `${results.length} file${results.length === 1 ? '' : 's'}: ${changed.length} ${values.check ? 'need formatting' : 'formatted'}, ${errors.length} with syntax errors.`,
      );
    }
    return errors.length || (values.check && changed.length) ? 1 : 0;
  },
};
