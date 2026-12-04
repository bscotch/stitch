/**
 * `stitch check`: report problems in a project's GML, the same ones the
 * editor shows.
 */
import {
  isDiagnosticLevel,
  ProjectSession,
  sessionDiagnostics,
  type DiagnosticLevel,
  type GmlServerSettings,
} from '@bscotch/gml-language-server';
import {
  jsonOption,
  printJson,
  projectOption,
  specOption,
  type Command,
} from '../command.ts';
import { CliError, findProject, findProjectSpecs } from '../context.ts';
import { gmlFileFilter, type ProjectGmlFile } from '../filters.ts';

/** Diagnostic codes whose severity can be set with `--rule` */
const rules = {
  deprecated: 'deprecated',
  'argument-type': 'argumentTypes',
  'missing-docs': 'missingDocs',
  'mixed-operators': 'mixedOperators',
  'argument-evaluation-order': 'argumentEvaluationOrder',
} as const satisfies Record<
  string,
  keyof NonNullable<GmlServerSettings['diagnostics']>
>;

const severityNames = ['error', 'warning', 'info', 'hint'] as const;
type Severity = (typeof severityNames)[number];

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
  settings?: GmlServerSettings;
  /**
   * Only report on files matching one of these: asset names, asset-tree
   * groups (including their subgroups), or GML file paths (see {@link gmlFileFilter})
   */
  only?: string[];
}

export interface CheckSummary {
  /** How many GML files were checked */
  files: number;
  results: CheckResult[];
}

/** Analyze a project and collect its diagnostics */
export async function checkProject(
  options: CheckOptions,
): Promise<CheckSummary> {
  const settings = options.settings ?? {};
  const session = await ProjectSession.open(options.yypPath, {
    specs: options.specs,
    autoDeclareGlobalsPrefixes:
      settings.diagnostics?.autoDeclaredGlobalsPrefixes,
  });
  try {
    const results: CheckResult[] = [];
    let files = 0;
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
      files++;
      for (const d of sessionDiagnostics(session, fileId, settings)) {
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
    return { files, results };
  } finally {
    session.dispose();
  }
}

function parseRules(values: string[] = []): GmlServerSettings['diagnostics'] {
  const diagnostics: Record<string, DiagnosticLevel> = {};
  for (const value of values) {
    const [code, level] = value.split('=');
    const key = rules[code as keyof typeof rules];
    if (!key || !isDiagnosticLevel(level)) {
      throw new CliError(
        `Invalid --rule "${value}". Use <code>=<level>, where <code> is one of ${Object.keys(rules).join(', ')} and <level> is one of off, hint, info, warning, error.`,
      );
    }
    diagnostics[key] = level;
  }
  return diagnostics;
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
    "Uses the `diagnostics` settings in the project's stitch.config.json.",
    '--rule overrides its levels; --suppress-group and --auto-declared-prefix',
    'add to its lists.',
  ].join('\n'),
  options: {
    rule: {
      type: 'string',
      multiple: true,
      placeholder: '<code>=<level>',
      description: `Set the level of an optional check (repeatable). Codes: ${Object.keys(rules).join(', ')}. Levels: off, hint, info, warning, error.`,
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
    ...jsonOption,
    ...projectOption,
    ...specOption,
  },
  examples: [
    'stitch check',
    'stitch check o_player Gameplay/Inventory',
    'stitch check o_player --min-severity warning',
    'stitch check --rule deprecated=warning --max-warnings 0',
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
    const { files, results } = await checkProject({
      yypPath,
      specs,
      only: positionals,
      settings: {
        diagnostics: {
          ...parseRules(values.rule as string[] | undefined),
          suppressGroups: values['suppress-group'] as string[] | undefined,
          autoDeclaredGlobalsPrefixes: values['auto-declared-prefix'] as
            string[] | undefined,
        },
      },
    });
    if (positionals.length && !files) {
      throw new CliError(
        `No project GML files match: ${positionals.join(', ')}`,
      );
    }
    const shown = results.filter(
      (r) =>
        severityNames.indexOf(r.severity) <=
        severityNames.indexOf(minSeverity as Severity),
    );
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
      console.error(
        `Checked ${files} file${files === 1 ? '' : 's'}: ${counts.length ? counts.join(', ') : 'no problems'}.`,
      );
    }
    return count('error') || count('warning') > maxWarnings ? 1 : 0;
  },
};
