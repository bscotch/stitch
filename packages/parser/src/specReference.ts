/**
 * A searchable reference of GameMaker's built-in functions, variables,
 * constants, enums and structs, made from `GmlSpec.xml` files.
 */
import { NativeTable } from './natives.ts';
import type { GmlSpec } from './spec.ts';
import { ids } from './symbols.ts';
import {
  formatUnion,
  functionMatchesTypes,
  globToRegex,
  hasFunctionTypeFilter,
  type FunctionTypeFilter,
} from './types.ts';

export type ReferenceKind =
  'function' | 'variable' | 'constant' | 'enum' | 'struct';

export const referenceKinds: readonly ReferenceKind[] = [
  'function',
  'variable',
  'constant',
  'enum',
  'struct',
];

export interface ReferenceParam {
  name: string;
  type: string;
  optional: boolean;
  description?: string;
}

export interface ReferenceMember {
  name: string;
  /** Type (struct fields) or value (enum members) */
  detail: string;
  description?: string;
}

export interface ReferenceEntry {
  kind: ReferenceKind;
  name: string;
  /** The runtime module it's from (e.g. `Base`) */
  module: string;
  /** One-line declaration, e.g. `array_sort(array: Array, ...): Undefined` */
  signature: string;
  /** The first sentence of the description, made shorter */
  summary: string;
  description?: string;
  deprecated: boolean;
  /** Where it's listed in an exported reference (e.g. `array`, `Color`) */
  group: string;
  /** For functions */
  params?: ReferenceParam[];
  returns?: string;
  /** For variables: whether each instance has its own */
  instance?: boolean;
  /** For variables: whether it can be assigned */
  writable?: boolean;
  /** For enums and structs */
  members?: ReferenceMember[];
}

/** Functions whose name prefix isn't a useful group (e.g. `sin`, `clamp`) */
const MIN_GROUP_SIZE = 3;

const MAX_SUMMARY_LENGTH = 160;

/** Prefixes whose second word makes the group (e.g. `ds_list`) */
const twoWordPrefixes = new Set(['ds']);

/** Shorten a description to its first sentence, without boilerplate */
export function summarizeSpecDescription(
  description: string | undefined,
): string {
  if (!description) return '';
  let text = description.replace(/\s+/g, ' ').trim();
  // The first sentence (but not "e.g." etc.)
  const end = text.search(/(?<!\b(?:e\.g|i\.e|etc|vs))\.(\s|$)/);
  if (end >= 0) text = text.slice(0, end + 1);
  text = text
    .replace(
      /^(With this|This|The) (function|variable|constant) (you can |can be used to |is used to |will |)/i,
      '',
    )
    .replace(/^returns /i, 'Returns ');
  if (text.length > MAX_SUMMARY_LENGTH) {
    const cut = text.lastIndexOf(' ', MAX_SUMMARY_LENGTH);
    text = `${text.slice(0, cut > 0 ? cut : MAX_SUMMARY_LENGTH)}…`;
  }
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function functionGroup(name: string): string {
  const words = name.split('_');
  if (words.length > 2 && twoWordPrefixes.has(words[0])) {
    return `${words[0]}_${words[1]}`;
  }
  return words[0];
}

/**
 * Make reference entries for GameMaker's built-ins, from GmlSpecs or the
 * native symbol table made from them. Types and signatures are formatted
 * the same way as in hover info (e.g. `Array<String>`, `Constant.Color`).
 */
export function referenceEntries(
  natives: NativeTable | readonly GmlSpec[],
): ReferenceEntry[] {
  const table =
    natives instanceof NativeTable ? natives : new NativeTable([...natives]);
  const list: ReferenceEntry[] = [];
  const members = (shape: string | undefined) => table.listMembers(shape);

  for (const symbol of [
    ...members(ids.globalShape),
    ...members(ids.instanceBase),
  ]) {
    const base = {
      name: symbol.name,
      module: symbol.native ?? 'Base',
      summary: summarizeSpecDescription(symbol.description),
      description: symbol.description,
      deprecated: !!symbol.deprecated,
    };
    const fn = table.getFunction(symbol.fn);
    if (symbol.kind === 'function' && fn) {
      list.push({
        ...base,
        kind: 'function',
        signature: table.formatSignature(fn, { keyword: false }),
        group: functionGroup(symbol.name),
        params: fn.params.map((id) => {
          const p = table.getSymbol(id)!;
          return {
            name: p.name,
            type: formatUnion(p.type),
            optional: !!p.optional,
            description: p.description || undefined,
          };
        }),
        returns: formatUnion(fn.returns),
      });
    } else if (symbol.kind === 'variable') {
      list.push({
        ...base,
        kind: 'variable',
        signature: `${symbol.name}: ${formatUnion(symbol.type)}`,
        group: symbol.instance ? 'instance' : 'global',
        instance: !!symbol.instance,
        writable: symbol.writable,
      });
    } else if (symbol.kind === 'constant') {
      // Constants with a class (e.g. `Constant.Color`) are grouped by it
      const type = symbol.type[0];
      list.push({
        ...base,
        kind: 'constant',
        signature: `${symbol.name}: ${formatUnion(symbol.type)}`,
        group: type?.constant && type.name ? type.name : 'Other',
      });
    } else if (symbol.kind === 'enum') {
      list.push({
        ...base,
        kind: 'enum',
        signature: `enum ${symbol.name}`,
        summary: '',
        group: 'enums',
        members: members(symbol.shape).map((m) => ({
          name: m.name,
          detail: String(m.value ?? m.idx),
          description: m.description,
        })),
      });
    }
  }

  for (const shape of table.shapes.values()) {
    if (shape.kind !== 'struct' || !shape.name) continue;
    const fields = members(shape.id);
    list.push({
      kind: 'struct',
      name: shape.name,
      module: fields[0]?.native ?? 'Base',
      signature: `struct ${shape.name}`,
      summary: '',
      deprecated: false,
      group: 'structs',
      members: fields.map((p) => ({
        name: p.name,
        detail: formatUnion(p.type),
        description: p.description,
      })),
    });
  }

  // Fold tiny function groups into one
  const groupSizes = new Map<string, number>();
  for (const e of list) {
    if (e.kind === 'function') {
      groupSizes.set(e.group, (groupSizes.get(e.group) ?? 0) + 1);
    }
  }
  for (const e of list) {
    if (e.kind === 'function' && groupSizes.get(e.group)! < MIN_GROUP_SIZE) {
      e.group = 'misc';
    }
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

//#region Searching

export interface SearchOptions extends FunctionTypeFilter {
  kinds?: ReferenceKind[];
  includeDeprecated?: boolean;
  limit?: number;
}

/**
 * Find entries matching a query, best matches first.
 *
 * - With a `*` the query is a name pattern (e.g. `array_*`, `*_ext`).
 * - Otherwise each word must appear in the name or description. Names
 *   matching more closely rank higher.
 * - With `takes` or `returns`, only functions whose types match those
 *   patterns (see {@link typeMatchesPattern}). The query can then be empty,
 *   to list every match by name.
 */
export function searchReference(
  entries: readonly ReferenceEntry[],
  query: string,
  options: SearchOptions = {},
): ReferenceEntry[] {
  const byType = hasFunctionTypeFilter(options);
  const candidates = entries.filter(
    (e) =>
      (options.includeDeprecated || !e.deprecated) &&
      (!options.kinds?.length || options.kinds.includes(e.kind)) &&
      (!byType ||
        (e.kind === 'function' &&
          functionMatchesTypes(
            {
              params: e.params?.map((p) => p.type) ?? [],
              returns: e.returns ?? 'Undefined',
            },
            options,
          ))),
  );
  const q = query.trim().toLowerCase();
  let results: ReferenceEntry[];
  if (!q && byType) {
    results = candidates;
  } else if (q.includes('*')) {
    const pattern = globToRegex(q);
    results = candidates.filter((e) => pattern.test(e.name));
  } else {
    const terms = q.split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    const scored: [ReferenceEntry, number][] = [];
    for (const entry of candidates) {
      const name = entry.name.toLowerCase();
      const words = name.split('_');
      const text = [
        entry.description ?? '',
        // A constant's type, split into words (`BlendMode` → `blend mode`)
        entry.kind === 'constant'
          ? entry.group.replace(/([a-z])([A-Z])/g, '$1 $2')
          : '',
        ...(entry.members ?? []).map((m) => m.name),
      ]
        .join(' ')
        .toLowerCase();
      let score = 0;
      let matchedAll = true;
      for (const term of terms) {
        if (words.includes(term)) score += 20;
        else if (name.includes(term)) score += 10;
        else if (text.includes(term)) score += 2;
        else {
          matchedAll = false;
          break;
        }
      }
      if (!matchedAll) continue;
      const joined = terms.join('_');
      if (name === joined) score += 100;
      else if (name.startsWith(joined)) score += 25;
      // Functions are what people usually look for
      if (entry.kind === 'function') score += 1;
      scored.push([entry, score]);
    }
    results = scored
      .sort(
        (a, b) =>
          b[1] - a[1] ||
          a[0].name.length - b[0].name.length ||
          a[0].name.localeCompare(b[0].name),
      )
      .map(([e]) => e);
  }
  return options.limit ? results.slice(0, options.limit) : results;
}

/** Find entries by exact name (ignoring case) */
export function findReferenceEntries(
  entries: readonly ReferenceEntry[],
  name: string,
): ReferenceEntry[] {
  const lower = name.toLowerCase();
  return entries.filter((e) => e.name.toLowerCase() === lower);
}

//#endregion

//#region Formatting

/** One line: the signature, and the summary if there's room */
export function formatEntryLine(entry: ReferenceEntry): string {
  const deprecated = entry.deprecated ? ' [deprecated]' : '';
  const summary = entry.summary ? ` — ${entry.summary}` : '';
  return `${entry.signature}${deprecated}${summary}`;
}

/** Everything about an entry, as plain text */
export function formatEntryDetails(entry: ReferenceEntry): string {
  const lines: string[] = [];
  const declaration =
    entry.kind === 'function'
      ? `function ${entry.signature}`
      : entry.kind === 'variable'
        ? `${entry.instance ? 'instance' : 'global'} variable ${entry.signature}${entry.writable === false ? ' (read-only)' : ''}`
        : entry.kind === 'constant'
          ? `constant ${entry.signature}`
          : entry.signature;
  lines.push(declaration);
  if (entry.deprecated) lines.push('', 'DEPRECATED');
  if (entry.description) lines.push('', entry.description);
  const documented = entry.params?.filter((p) => p.description) ?? [];
  if (documented.length) {
    lines.push('', 'Parameters:');
    for (const p of documented) {
      lines.push(`  ${p.name}${p.optional ? '?' : ''}: ${p.description}`);
    }
  }
  if (entry.members?.length) {
    lines.push('', entry.kind === 'enum' ? 'Members:' : 'Fields:');
    for (const m of entry.members) {
      const sep = entry.kind === 'enum' ? ' = ' : ': ';
      lines.push(
        `  ${m.name}${sep}${m.detail}${m.description ? ` — ${m.description}` : ''}`,
      );
    }
  }
  if (entry.module && entry.module.toLowerCase() !== 'base') {
    lines.push('', `Module: ${entry.module}`);
  }
  return lines.join('\n');
}

//#endregion
