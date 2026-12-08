/**
 * `stitch functions`: find a project's functions and constructors (and
 * built-ins) by name and by the types they take and return.
 */
import { cliName } from '../cliName.ts';
import { ProjectSession } from '@bscotch/gml-language-server';
import { globToRegex, type SymbolEntry } from '@bscotch/gml-parser';
import {
  jsonOption,
  printJson,
  projectOption,
  specOption,
  type Command,
} from '../command.ts';
import { CliError, findProject, findProjectSpecs } from '../context.ts';
import { locate } from './project.ts';

interface FunctionReport {
  name: string;
  kind: 'function' | 'constructor';
  /** e.g. `add(p: Struct.Point): Real` */
  signature: string;
  params: { name: string; type: string; optional: boolean }[];
  returns: string;
  builtIn: boolean;
  deprecated: boolean;
  /** `file:line`, for project functions */
  definedAt?: string;
}

function report(
  session: ProjectSession,
  symbol: SymbolEntry,
): FunctionReport | undefined {
  const { table } = session.analyzer;
  const fn = table.getFunction(symbol.fn);
  if (!fn) return undefined;
  const types = session.queries.functionTypes(fn);
  return {
    name: symbol.name,
    kind: symbol.kind === 'constructor' ? 'constructor' : 'function',
    signature: table.formatSignature(fn, { keyword: false }),
    params: fn.params.map((id, i) => {
      const p = table.getSymbol(id);
      return {
        name: p?.name ?? '?',
        type: types.params[i],
        optional: !!p?.optional,
      };
    }),
    returns: types.returns,
    builtIn: !!symbol.native,
    deprecated: !!symbol.deprecated,
    definedAt: locate(session, symbol.def),
  };
}

const functions: Command = {
  name: 'functions',
  args: '[name]',
  summary:
    "Find the project's functions and constructors by name, or by the types they take and return.",
  description: [
    'The name can contain `*` (e.g. `inventory_*`); without one it matches',
    'any name containing it. --takes and --returns keep only functions',
    'whose parameter or return types mention those types: a type matches',
    'more specific ones (`Asset` matches `Asset.GMSprite`), ignores type',
    'arguments (`Array` matches `Array<Real>`), also matches the items of',
    'arrays, and can use `*` (e.g. `Id.Ds*`). Untyped parameters never',
    'match. Built-in functions are included unless --project-only is given.',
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
    'project-only': {
      type: 'boolean',
      description: 'Leave out built-in functions.',
    },
    deprecated: {
      type: 'boolean',
      description: 'Include deprecated built-ins.',
    },
    limit: {
      type: 'string',
      placeholder: '<n>',
      description: 'The most results to show (default 50, 0 for all).',
    },
    ...jsonOption,
    ...projectOption,
    ...specOption,
  },
  examples: [
    `${cliName} functions --takes Asset.GMSprite`,
    `${cliName} functions --returns Struct.Inventory --project-only`,
    `${cliName} functions "inventory_*" --takes Real`,
  ],
  async run({ positionals, values }) {
    const name = positionals.join(' ').trim();
    const takes = (values.takes as string[] | undefined) ?? [];
    const returns = values.returns as string | undefined;
    if (!name && !takes.length && !returns) {
      throw new CliError(
        'Give a name to look for, or types with --takes or --returns.',
      );
    }
    const limit = values.limit === undefined ? 50 : Number(values.limit);
    if (!Number.isInteger(limit) || limit < 0) {
      throw new CliError('--limit must be a whole number.');
    }
    const nameMatches = name.includes('*')
      ? (n: string) => globToRegex(name).test(n)
      : (n: string) => n.toLowerCase().includes(name.toLowerCase());

    const yypPath = await findProject({
      project: values.project as string | undefined,
    });
    const session = await ProjectSession.open(yypPath, {
      specs:
        (values.spec as string[] | undefined) ??
        (await findProjectSpecs(yypPath)),
    });
    try {
      const found = session.queries
        .findFunctions({
          takes,
          returns,
          includeNative: !values['project-only'],
        })
        .filter(
          (s) =>
            nameMatches(s.name) &&
            (values.deprecated || !s.native || !s.deprecated),
        )
        // The project's own first
        .sort((a, b) => Number(!!a.native) - Number(!!b.native));
      const reports = found.map((s) => report(session, s)).filter((r) => !!r);
      const shown = limit ? reports.slice(0, limit) : reports;
      if (values.json) {
        printJson(shown);
      } else if (!shown.length) {
        console.error('No functions match.');
      } else {
        console.log(
          shown
            .map(
              (r) =>
                `${r.signature}${r.deprecated ? ' [deprecated]' : ''}  (${r.definedAt ?? 'built-in'})`,
            )
            .join('\n'),
        );
        if (shown.length < reports.length) {
          console.error(
            `(${reports.length - shown.length} more: use --limit to see them)`,
          );
        }
      }
      return reports.length ? 0 : 1;
    } finally {
      session.dispose();
    }
  },
};

export const functionsCommand = functions;
