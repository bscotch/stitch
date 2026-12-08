/**
 * `stitch check`: report problems in a project's GML, the same ones the
 * editor shows.
 */
import { cliName } from '../cliName.ts';
import {
  ProjectSession,
  sessionDiagnostics,
} from '@bscotch/gml-language-server';
import {
  diagnosticLevels,
  loadStitchConfig,
  stitchConfigFilename,
  stitchLocalConfigFilename,
  type DiagnosticLevel,
  type DiagnosticsConfig,
  type StitchConfigInput,
} from '@bscotch/stitch-config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { newResults } from '../checkSince.ts';
import {
  jsonOption,
  printJson,
  projectOption,
  specOption,
  type Command,
} from '../command.ts';
import { CliError, findProject, findProjectSpecs } from '../context.ts';
import { gmlFileFilter, type ProjectGmlFile } from '../filters.ts';
import {
  diffSince,
  exportProjectAt,
  resolveCommit,
  withTempDir,
} from '../git.ts';

/** Diagnostic codes whose severity can be set with `--rule` */
const rules = {
  deprecated: 'deprecated',
  'argument-type': 'argumentTypes',
  'missing-docs': 'missingDocs',
  'mixed-operators': 'mixedOperators',
  'argument-evaluation-order': 'argumentEvaluationOrder',
} as const satisfies Record<string, keyof DiagnosticsConfig>;

type Severity = Exclude<DiagnosticLevel, 'off'>;
/** Most severe first */
const severityNames = diagnosticLevels
  .filter((level): level is Severity => level !== 'off')
  .reverse();

export interface CheckResult {
  /** Path relative to the project folder (POSIX) */
  file: string;
  /** 1-based */
  line: number;
  /** 1-based */
  column: number;
  endLine: number;
  endColumn: number;
  severity: Severity;
  code: string;
  message: string;
}

export interface CheckOptions {
  yypPath: string;
  specs?: string[];
  /** Stitch config values that take precedence over the config files */
  settings?: StitchConfigInput;
  /**
   * Only report on files matching one of these: asset names, asset-tree
   * groups (including their subgroups), or GML file paths (see {@link gmlFileFilter})
   */
  only?: string[];
  /**
   * A git ref (branch, tag, commit, `HEAD~2`, ...). Only report problems
   * that the project, as it is on disk, doesn't share with that commit.
   */
  since?: string;
  /**
   * With `since`: compare with the project as it was at this git ref
   * instead of as it is on disk.
   */
  until?: string;
}

export interface CheckSummary {
  /** How many GML files were checked */
  files: number;
  /** The problems found (with `since`: the new ones) */
  results: CheckResult[];
  /** With `since`: the problems that were already there at that commit */
  existing?: CheckResult[];
  /**
   * With `since`: the problems the commit had that are gone, as they were
   * then (paths and lines are the commit's). With `only`, just those in
   * the files reported on; those in files deleted since only without it.
   */
  fixed?: CheckResult[];
}

/**
 * Analyze a project and collect its diagnostics. With `since`, the project
 * is also analyzed as it was at that commit (from a copy in a temp folder),
 * to tell which problems are new. With `until` too, the project as it was
 * at that commit takes the place of the one on disk.
 */
export async function checkProject(
  options: CheckOptions,
): Promise<CheckSummary> {
  if (options.since === undefined) {
    if (options.until !== undefined) {
      throw new CliError('--until needs --since.');
    }
    const { files, results } = await collect(options);
    return { files, results };
  }
  const { yypPath, since, until } = options;
  const dir = path.dirname(yypPath);
  const sinceCommit = await resolveCommit(dir, since);
  const untilCommit =
    until === undefined
      ? undefined
      : await resolveCommit(dir, until, '--until');
  return await withTempDir(async (temp) => {
    let currentYypPath = yypPath;
    if (untilCommit) {
      const into = path.join(temp, 'until');
      await fs.mkdir(into);
      const exported = await exportProjectAt(yypPath, untilCommit, into);
      if (!exported) {
        throw new CliError(`--until: there is no project here at "${until}".`);
      }
      await copyConfig(yypPath, exported);
      currentYypPath = exported;
    }
    const current = await collect({ ...options, yypPath: currentYypPath });

    const into = path.join(temp, 'since');
    await fs.mkdir(into);
    const oldYypPath = await exportProjectAt(yypPath, sinceCommit, into);
    // The whole project: the filters are for the current one
    if (oldYypPath) await copyConfig(yypPath, oldYypPath);
    const baseline = oldYypPath
      ? await collect({ ...options, yypPath: oldYypPath, only: undefined })
      : { results: [] as CheckResult[] };
    const diff = await diffSince(yypPath, sinceCommit, untilCommit);
    const split = newResults(current.results, baseline.results, diff);
    if (options.only?.length) {
      // As they were called at the commit
      const reported = new Set(
        current.checked.map((file) => diff.get(file)?.oldPath ?? file),
      );
      split.fixed = split.fixed.filter((r) => reported.has(r.file));
    }
    return { files: current.files, ...split };
  });
}

/**
 * Give a copy of a project's past the project's current Stitch config, so
 * that both are checked by the same rules.
 */
async function copyConfig(yypPath: string, oldYypPath: string) {
  for (const name of [stitchConfigFilename, stitchLocalConfigFilename]) {
    const to = path.join(path.dirname(oldYypPath), name);
    await fs.rm(to, { force: true });
    await fs
      .copyFile(path.join(path.dirname(yypPath), name), to)
      .catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') throw err;
      });
  }
}

async function collect(
  options: CheckOptions,
): Promise<CheckSummary & { checked: string[] }> {
  const session = await ProjectSession.open(options.yypPath, {
    specs: options.specs,
    settings: options.settings,
  });
  try {
    const results: CheckResult[] = [];
    const checked: string[] = [];
    const fileOf = (fileId: string): ProjectGmlFile => ({
      path: session.pathOf(fileId),
      asset: session.sourceFile(fileId)?.asset,
    });
    const include = options.only?.length
      ? gmlFileFilter(
          session.project,
          session.fileIds.map(fileOf),
          options.only,
        )
      : undefined;
    for (const fileId of session.fileIds) {
      if (include && !include(fileOf(fileId))) continue;
      checked.push(fileId);
      for (const d of sessionDiagnostics(session, fileId)) {
        results.push({
          file: fileId,
          line: d.range.start.line + 1,
          column: d.range.start.character + 1,
          endLine: d.range.end.line + 1,
          endColumn: d.range.end.character + 1,
          severity: severityNames[(d.severity ?? 1) - 1],
          code: String(d.code),
          message: typeof d.message === 'string' ? d.message : d.message.value,
        });
      }
    }
    results.sort(
      (a, b) =>
        a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column,
    );
    return { files: checked.length, results, checked };
  } finally {
    session.dispose();
  }
}

function parseRules(values: string[] = []): Record<string, DiagnosticLevel> {
  const diagnostics: Record<string, DiagnosticLevel> = {};
  for (const value of values) {
    const [code, level] = value.split('=');
    const key = rules[code as keyof typeof rules];
    if (!key || !(diagnosticLevels as readonly string[]).includes(level)) {
      throw new CliError(
        `Invalid --rule "${value}". Use <code>=<level>, where <code> is one of ${Object.keys(rules).join(', ')} and <level> is one of ${diagnosticLevels.join(', ')}.`,
      );
    }
    diagnostics[key] = level as DiagnosticLevel;
  }
  return diagnostics;
}

/**
 * The `--suppress-group` and `--auto-declared-prefix` values, added to the
 * lists in the project's Stitch config (as overrides, they'd replace them)
 */
async function addedLists(
  yypPath: string,
  suppressGroups: string[] | undefined,
  prefixes: string[] | undefined,
): Promise<StitchConfigInput['diagnostics']> {
  if (!suppressGroups && !prefixes) return {};
  const { config } = await loadStitchConfig({
    projectDir: path.dirname(yypPath),
  });
  return {
    suppressGroups: suppressGroups && [
      ...config.diagnostics.suppressGroups,
      ...suppressGroups,
    ],
    autoDeclaredGlobalsPrefixes: prefixes && [
      ...config.diagnostics.autoDeclaredGlobalsPrefixes,
      ...prefixes,
    ],
  };
}

export const checkCommand: Command = {
  name: 'check',
  args: '[assets, groups or files...]',
  summary: "Report problems in a project's GML code.",
  description: [
    'Analyzes the whole project (problems in one file can depend on others),',
    'then reports on the given assets, asset-tree groups (including their',
    'subgroups) and GML files (default: all).',
    'Problems are printed as `file:line:column severity code: message`, with',
    'paths relative to the project folder.',
    '',
    'Exits with 1 if there are errors (or more warnings than --max-warnings).',
    '',
    'Uses the `diagnostics` settings of the Stitch config (stitch.config.json).',
    '--rule overrides its levels; --suppress-group and --auto-declared-prefix',
    'add to its lists.',
    '',
    'With --since, only problems that are new since a git commit are reported',
    '(and counted for the exit code): the project is also checked as it was at',
    'that commit, by the current settings, and the problems it already had are',
    'left out. That includes problems in files that have not changed since.',
    'Nothing in the repository or project is touched: the old version is read',
    'into a temp folder that is removed afterwards.',
    '',
    'With --until as well, the project as it was at another commit is checked',
    'instead of the one on disk (uncommitted changes play no part), to see what',
    'changed between two commits.',
  ].join('\n'),
  options: {
    rule: {
      type: 'string',
      multiple: true,
      placeholder: '<code>=<level>',
      description: `Set the level of an optional check (repeatable). Codes: ${Object.keys(rules).join(', ')}. Levels: ${diagnosticLevels.join(', ')}.`,
    },
    'min-severity': {
      type: 'string',
      placeholder: '<level>',
      description: 'Only report problems at least this severe (default: hint).',
    },
    'max-warnings': {
      type: 'string',
      placeholder: '<n>',
      description: 'Fail if there are more warnings than this.',
    },
    'suppress-group': {
      type: 'string',
      multiple: true,
      placeholder: '<folder>',
      description:
        'An asset-tree folder (e.g. Libraries/Vendor) whose files get no diagnostics (repeatable).',
    },
    'auto-declared-prefix': {
      type: 'string',
      multiple: true,
      placeholder: '<prefix>',
      description:
        'Undeclared variables with this prefix are assumed to exist (repeatable).',
    },
    since: {
      type: 'string',
      placeholder: '<ref>',
      description:
        'Only report problems that are new since this git commit (a branch, tag, hash, HEAD~1, ...). Uncommitted changes count as new.',
    },
    until: {
      type: 'string',
      placeholder: '<ref>',
      description:
        'With --since: check the project as it was at this git commit, instead of as it is on disk.',
    },
    ...jsonOption,
    ...projectOption,
    ...specOption,
  },
  examples: [
    `${cliName} check`,
    `${cliName} check o_player Gameplay/Inventory`,
    `${cliName} check o_player --min-severity warning`,
    `${cliName} check --rule deprecated=warning --max-warnings 0`,
    `${cliName} check --since HEAD`,
    `${cliName} check --since abc123~1 --until abc123`,
  ],
  async run({ positionals, values }) {
    const minSeverity = (values['min-severity'] as string) ?? 'hint';
    if (!severityNames.includes(minSeverity as Severity)) {
      throw new CliError(
        `--min-severity must be one of ${severityNames.join(', ')}.`,
      );
    }
    const maxWarnings =
      values['max-warnings'] === undefined
        ? Infinity
        : Number(values['max-warnings']);
    if (Number.isNaN(maxWarnings)) {
      throw new CliError('--max-warnings must be a number.');
    }
    const yypPath = await findProject({
      project: values.project as string | undefined,
    });
    const specs =
      (values.spec as string[] | undefined) ??
      (await findProjectSpecs(yypPath));
    const since = values.since as string | undefined;
    const until = values.until as string | undefined;
    const { files, results, existing, fixed } = await checkProject({
      yypPath,
      specs,
      only: positionals,
      since,
      until,
      settings: {
        diagnostics: {
          ...parseRules(values.rule as string[] | undefined),
          ...(await addedLists(
            yypPath,
            values['suppress-group'] as string[] | undefined,
            values['auto-declared-prefix'] as string[] | undefined,
          )),
        },
      },
    });
    if (positionals.length && !files) {
      throw new CliError(
        `No project GML files match: ${positionals.join(', ')}`,
      );
    }
    const severeEnough = (r: CheckResult) =>
      severityNames.indexOf(r.severity) <=
      severityNames.indexOf(minSeverity as Severity);
    const shown = results.filter(severeEnough);
    const count = (s: Severity) => shown.filter((r) => r.severity === s).length;
    if (values.json) {
      printJson(shown);
    } else {
      for (const r of shown) {
        console.log(
          `${r.file}:${r.line}:${r.column} ${r.severity} ${r.code}: ${r.message}`,
        );
      }
      const counts = severityNames
        .map((s) => [s, count(s)] as const)
        .filter(([, n]) => n)
        .map(([s, n]) => `${n} ${s}${n === 1 || s === 'info' ? '' : 's'}`);
      const hidden = existing?.filter(severeEnough).length ?? 0;
      const gone = fixed?.filter(severeEnough).length ?? 0;
      const found =
        since === undefined
          ? counts.join(', ') || 'no problems'
          : `${counts.length ? `${counts.join(', ')} new` : 'no new problems'}${until === undefined ? '' : ` in ${until}`} since ${since} (${hidden} existing problem${hidden === 1 ? '' : 's'} hidden, ${gone} fixed)`;
      console.error(
        `Checked ${files} file${files === 1 ? '' : 's'}: ${found}.`,
      );
    }
    return count('error') || count('warning') > maxWarnings ? 1 : 0;
  },
};
