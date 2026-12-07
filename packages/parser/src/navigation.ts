/**
 * Navigation queries: a file's outline (document symbols), and who calls
 * what (call hierarchy).
 */
import {
  childrenOf,
  type Identifier,
  type Node,
  type StructLiteral,
} from '@bscotch/gml-syntax';
import type { CallInfo, FunctionRange } from './analysis.types.ts';
import type { GmlQueries } from './queries.ts';
import type { FunctionId, SymbolEntry } from './symbols.ts';

//#region Outline

export type OutlineKind =
  | 'function'
  | 'constructor'
  | 'method'
  | 'variable'
  | 'field'
  | 'struct'
  | 'enum'
  | 'enumMember'
  | 'macro'
  | 'region';

/** An entry in a file's outline */
export interface OutlineNode {
  name: string;
  kind: OutlineKind;
  /** The whole declaration */
  start: number;
  end: number;
  /** The name (for regions, the `#region` line) */
  nameStart: number;
  nameEnd: number;
  /** The symbol it declares, if any */
  symbol?: SymbolEntry;
  children: OutlineNode[];
}

/**
 * A file's outline: its functions, constructors (with their members), enums,
 * macros, `static` and `globalvar` variables, the instance, struct and
 * global variables it declares, and `#region`s. Local variables are left
 * out, except those holding functions.
 */
export function documentOutline(
  queries: GmlQueries,
  fileId: string,
): OutlineNode[] {
  const parsed = queries.analyzer.getFile(fileId);
  if (!parsed) return [];
  const table = queries.analyzer.table;

  const symbolAt = (ident: Identifier) => {
    const ref = queries.referenceAt(fileId, ident.start);
    return ref?.start === ident.start ? queries.symbolOf(ref) : undefined;
  };
  /** The symbol an identifier declares, if this is its declaration */
  const declaredBy = (ident: Identifier) => {
    const symbol = symbolAt(ident);
    if (!symbol || symbol.local || symbol.parameter) return undefined;
    return symbol.def?.file === fileId && symbol.def.start === ident.start
      ? symbol
      : undefined;
  };
  const isMember = (symbol: SymbolEntry | undefined) =>
    !!symbol && (symbol.instance || !!symbol.static);

  const entry = (
    name: Identifier,
    range: Node,
    kind: OutlineKind,
    symbol?: SymbolEntry,
  ): OutlineNode => ({
    name: name.name,
    kind,
    start: range.start,
    end: range.end,
    nameStart: name.start,
    nameEnd: name.end,
    symbol,
    children: [],
  });

  /** An entry for a name given a value (assignments, declarators, properties) */
  const valueEntry = (
    name: Identifier,
    range: Node,
    value: Node | null,
    symbol: SymbolEntry | undefined,
    out: OutlineNode[],
  ) => {
    let kind: OutlineKind = isMember(symbol) ? 'field' : 'variable';
    if (value?.kind === 'FunctionExpression') {
      kind = value.isConstructor
        ? 'constructor'
        : isMember(symbol)
          ? 'method'
          : 'function';
    } else if (value?.kind === 'StructLiteral') {
      kind = 'struct';
    }
    const node = entry(name, range, kind, symbol);
    if (value?.kind === 'FunctionExpression') {
      visit(value.body, node.children);
    } else if (value?.kind === 'StructLiteral') {
      structProperties(value, node.children);
    } else if (value) {
      visit(value, node.children);
    }
    out.push(node);
  };

  const structProperties = (struct: StructLiteral, out: OutlineNode[]) => {
    for (const prop of struct.properties) {
      if (prop.key.kind !== 'Identifier') {
        if (prop.value) visit(prop.value, out);
        continue;
      }
      valueEntry(prop.key, prop, prop.value, symbolAt(prop.key), out);
    }
  };

  const visit = (node: Node, out: OutlineNode[]): void => {
    switch (node.kind) {
      case 'FunctionDeclaration': {
        const symbol = symbolAt(node.name);
        const kind: OutlineKind = node.isConstructor
          ? 'constructor'
          : isMember(symbol)
            ? 'method'
            : 'function';
        const fn = entry(node.name, node, kind, symbol);
        visit(node.body, fn.children);
        out.push(fn);
        return;
      }
      case 'FunctionExpression': {
        // (Functions assigned to something are handled by `valueEntry`)
        const children: OutlineNode[] = [];
        visit(node.body, children);
        if (!node.name && !children.length) return;
        out.push({
          name: node.name?.name ?? '<function>',
          kind: node.isConstructor ? 'constructor' : 'function',
          start: node.start,
          end: node.end,
          nameStart: node.name?.start ?? node.start,
          nameEnd: node.name?.end ?? node.start + 'function'.length,
          children,
        });
        return;
      }
      case 'EnumDeclaration': {
        const symbol = symbolAt(node.name);
        const e = entry(node.name, node, 'enum', symbol);
        const shape = symbol?.shape;
        for (const member of node.members) {
          const memberSymbol = shape
            ? table.findMember(shape, member.name.name)
            : undefined;
          e.children.push(
            entry(member.name, member, 'enumMember', memberSymbol),
          );
        }
        out.push(e);
        return;
      }
      case 'MacroDeclaration':
        out.push(entry(node.name, node, 'macro', symbolAt(node.name)));
        return;
      case 'VariableDeclaration':
        for (const d of node.declarators) {
          if (node.keyword !== 'var') {
            valueEntry(d.name, d, d.init, symbolAt(d.name), out);
          } else if (d.init?.kind === 'FunctionExpression') {
            valueEntry(d.name, d, d.init, symbolAt(d.name), out);
          } else if (d.init) {
            visit(d.init, out);
          }
        }
        return;
      case 'Assignment': {
        let target: Identifier | undefined;
        if (node.target.kind === 'Identifier') target = node.target;
        else if (
          node.target.kind === 'MemberExpression' &&
          node.target.object.kind === 'Identifier' &&
          ['self', 'global'].includes(node.target.object.name)
        ) {
          target = node.target.property;
        }
        const symbol = target && declaredBy(target);
        if (target && symbol) {
          valueEntry(target, node, node.value, symbol, out);
        } else {
          visit(node.value, out);
        }
        return;
      }
    }
    for (const child of childrenOf(node)) visit(child, out);
  };

  const roots: OutlineNode[] = [];
  visit(parsed.parsed.ast, roots);
  addRegions(
    roots,
    regionsOf(parsed.text, parsed.parsed.tokens, parsed.text.length),
  );
  return roots;
}

/** `#region`s, paired with their `#endregion`s, outermost first */
function regionsOf(
  text: string,
  tokens: readonly { kind: string; start: number; end: number }[],
  fileEnd: number,
): OutlineNode[] {
  const regions: OutlineNode[] = [];
  const open: OutlineNode[] = [];
  for (const token of tokens) {
    if (token.kind === 'region') {
      const name = text
        .slice(token.start, token.end)
        .replace(/^#region/, '')
        .trim();
      const region: OutlineNode = {
        name: name || '#region',
        kind: 'region',
        start: token.start,
        end: fileEnd,
        nameStart: token.start,
        nameEnd: token.end,
        children: [],
      };
      regions.push(region);
      open.push(region);
    } else if (token.kind === 'endregion') {
      const region = open.pop();
      if (region) region.end = token.end;
    }
  }
  return regions;
}

/**
 * Insert regions into an outline, moving the entries they contain into them.
 * (Regions are inserted outermost first, so nested regions land inside.)
 */
function addRegions(roots: OutlineNode[], regions: OutlineNode[]) {
  const contains = (outer: OutlineNode, inner: OutlineNode) =>
    outer.start <= inner.start && inner.end <= outer.end;
  for (const region of regions) {
    let list = roots;
    for (;;) {
      const parent = list.find(
        (n) =>
          contains(n, region) &&
          !(n.start === region.start && n.end === region.end),
      );
      if (!parent) break;
      list = parent.children;
    }
    const inside = list.filter((n) => contains(region, n));
    region.children.push(...inside);
    const rest = list.filter((n) => !contains(region, n));
    rest.push(region);
    rest.sort((a, b) => a.start - b.start);
    list.splice(0, list.length, ...rest);
  }
}

//#endregion

//#region Call hierarchy

/**
 * Something that makes calls: a function, or the top-level code of a file
 * (a script's, an object event's, or creation code).
 */
export interface CallableItem {
  /** The function's id, or `file:<fileId>` for a file's top-level code */
  id: string;
  name: string;
  kind: 'function' | 'constructor' | 'method' | 'file';
  file: string;
  /** The whole function (or file) */
  start: number;
  end: number;
  nameStart: number;
  nameEnd: number;
  /** For functions, the symbol they're assigned to (if any) */
  symbol?: SymbolEntry;
}

export interface CallHierarchyCall {
  /** The caller (for incoming calls) or callee (for outgoing calls) */
  item: CallableItem;
  /** Where the calls are, in the caller's file (the callee's name) */
  ranges: { start: number; end: number }[];
}

const fileItemPrefix = 'file:';

/** The item for a file's top-level code */
export function fileCallable(
  queries: GmlQueries,
  fileId: string,
): CallableItem | undefined {
  const parsed = queries.analyzer.getFile(fileId);
  if (!parsed) return undefined;
  const source = parsed.file;
  let name = source.asset;
  if (source.kind === 'objectEvent' && source.event) {
    name = `${source.asset} (${source.event})`;
  } else if (source.kind === 'roomCreation') {
    name = `${source.asset} (creation code)`;
  } else if (source.kind === 'instanceCreation') {
    name = `${source.asset} (${source.object ?? 'instance'} creation code)`;
  }
  return {
    id: `${fileItemPrefix}${fileId}`,
    name,
    kind: 'file',
    file: fileId,
    start: 0,
    end: parsed.text.length,
    nameStart: 0,
    nameEnd: 0,
  };
}

/** The item for a function, given where it's defined */
function functionCallable(
  queries: GmlQueries,
  fileId: string,
  range: FunctionRange,
): CallableItem {
  const table = queries.analyzer.table;
  const fn = table.getFunction(range.fn);
  // Functions assigned to a name get their id from the name's symbol id
  const symbol = range.fn.startsWith('fn:')
    ? (table.getSymbol(range.fn.slice('fn:'.length)) ??
      table.getSymbol(`global/${range.fn.slice('fn:'.length)}`))
    : undefined;
  const ownSymbol =
    symbol?.fn === range.fn ? symbol : assignedTo(queries, fileId, range);
  let nameStart = range.nameStart;
  let nameEnd = range.nameEnd;
  if (nameStart === undefined) {
    const def = ownSymbol?.def;
    if (def && def.file === fileId) {
      nameStart = def.start;
      nameEnd = def.end;
    } else {
      nameStart = range.start;
      nameEnd = range.start + 'function'.length;
    }
  }
  return {
    id: range.fn,
    name: fn?.name || ownSymbol?.name || '<function>',
    kind: fn?.isConstructor
      ? 'constructor'
      : ownSymbol?.instance || ownSymbol?.static
        ? 'method'
        : 'function',
    file: fileId,
    start: range.start,
    end: range.end,
    nameStart,
    nameEnd: nameEnd!,
    symbol: ownSymbol,
  };
}

/**
 * The symbol a function without a stable id is assigned to (e.g. a `static`
 * in a constructor): the last reference before it that refers to it.
 */
function assignedTo(
  queries: GmlQueries,
  fileId: string,
  range: FunctionRange,
): SymbolEntry | undefined {
  const refs = queries.analyzer.getAnalysis(fileId)?.refs ?? [];
  for (let i = refs.length - 1; i >= 0; i--) {
    const ref = refs[i];
    if (ref.end > range.start) continue;
    const symbol = queries.analyzer.table.getSymbol(ref.symbol);
    if (symbol?.fn === range.fn) return symbol;
    // (Only look at the assignment's target, not earlier code)
    if (range.start - ref.end > 64) return undefined;
  }
  return undefined;
}

/** The innermost function containing an offset, else the file's top level */
export function enclosingCallable(
  queries: GmlQueries,
  fileId: string,
  offset: number,
): CallableItem | undefined {
  const range = innermostFunction(queries, fileId, offset);
  return range
    ? functionCallable(queries, fileId, range)
    : fileCallable(queries, fileId);
}

function innermostFunction(
  queries: GmlQueries,
  fileId: string,
  offset: number,
): FunctionRange | undefined {
  let best: FunctionRange | undefined;
  for (const range of queries.analyzer.getAnalysis(fileId)?.functions ?? []) {
    if (range.start > offset || range.end <= offset) continue;
    if (!best || range.end - range.start <= best.end - best.start) {
      best = range;
    }
  }
  return best;
}

/**
 * Where a function is defined. (Where more than one file assigns the same
 * member a function, prefers the file with the member's declaration.)
 */
export function callableFor(
  queries: GmlQueries,
  fnId: FunctionId,
): CallableItem | undefined {
  const { analyzer } = queries;
  const anonymous = fnId.match(/^fn@(.+):(\d+)$/);
  const candidates = anonymous
    ? [anonymous[1]]
    : [
        analyzer.table.getSymbol(fnId.slice('fn:'.length))?.def?.file,
        analyzer.table.getSymbol(`global/${fnId.slice('fn:'.length)}`)?.def
          ?.file,
      ].filter((f): f is string => !!f);
  for (const fileId of candidates) {
    const range = analyzer
      .getAnalysis(fileId)
      ?.functions.find((f) => f.fn === fnId);
    if (range) return functionCallable(queries, fileId, range);
  }
  for (const fileId of analyzer.fileIds) {
    const range = analyzer
      .getAnalysis(fileId)
      ?.functions.find((f) => f.fn === fnId);
    if (range) return functionCallable(queries, fileId, range);
  }
  return undefined;
}

/**
 * The callable at an offset: the function referenced or declared there,
 * else the function (or file) containing it.
 */
export function callableAt(
  queries: GmlQueries,
  fileId: string,
  offset: number,
): CallableItem | undefined {
  const ref = queries.referenceAt(fileId, offset);
  const symbol = queries.symbolOf(ref);
  if (symbol?.fn && !symbol.native) {
    const item = callableFor(queries, symbol.fn);
    if (item) return item;
  }
  // On the `function` keyword or name of an anonymous function
  const range = innermostFunction(queries, fileId, offset);
  if (range && offset <= range.start + 'function'.length) {
    return functionCallable(queries, fileId, range);
  }
  return enclosingCallable(queries, fileId, offset);
}

/** The callee's name in a call (e.g. `b` in `a.b(c)`) */
function calleeRange(queries: GmlQueries, fileId: string, call: CallInfo) {
  const refs = queries.analyzer.getAnalysis(fileId)?.refs ?? [];
  const calleeEnd = call.args[0]?.start ?? call.end;
  let matched: { start: number; end: number } | undefined;
  let last: { start: number; end: number } | undefined;
  for (const ref of refs) {
    if (ref.start < call.start) continue;
    if (ref.start >= calleeEnd) break;
    last = ref;
    if (queries.analyzer.table.getSymbol(ref.symbol)?.fn === call.fn) {
      matched = ref;
    }
  }
  const range = matched ?? last ?? call;
  return { start: range.start, end: range.end };
}

function sameItem(a: CallableItem, b: CallableItem) {
  return a.id === b.id && a.file === b.file && a.start === b.start;
}

/** The calls a function (or file's top-level code) makes, by callee */
export function outgoingCalls(
  queries: GmlQueries,
  item: CallableItem,
): CallHierarchyCall[] {
  const calls = queries.analyzer.getAnalysis(item.file)?.calls ?? [];
  const byCallee = new Map<string, CallHierarchyCall>();
  for (const call of calls) {
    if (call.start < item.start || call.end > item.end) continue;
    const caller = enclosingCallable(queries, item.file, call.start);
    if (!caller || !sameItem(caller, item)) continue;
    const fn = queries.analyzer.table.getFunction(call.fn);
    if (!fn || fn.symbol) continue; // (Built-ins and extensions have no code)
    let entry = byCallee.get(call.fn);
    if (!entry) {
      const callee = callableFor(queries, call.fn);
      if (!callee) continue;
      entry = { item: callee, ranges: [] };
      byCallee.set(call.fn, entry);
    }
    entry.ranges.push(calleeRange(queries, item.file, call));
  }
  return [...byCallee.values()];
}

/** The functions (and files' top-level code) that call a function */
export function incomingCalls(
  queries: GmlQueries,
  item: CallableItem,
): CallHierarchyCall[] {
  if (item.kind === 'file') return [];
  const { analyzer } = queries;
  const byCaller = new Map<string, CallHierarchyCall>();
  for (const fileId of analyzer.fileIds) {
    for (const call of analyzer.getAnalysis(fileId)?.calls ?? []) {
      if (call.fn !== item.id) continue;
      const caller = enclosingCallable(queries, fileId, call.start);
      if (!caller) continue;
      const key = `${caller.file}:${caller.start}:${caller.id}`;
      let entry = byCaller.get(key);
      if (!entry) {
        entry = { item: caller, ranges: [] };
        byCaller.set(key, entry);
      }
      entry.ranges.push(calleeRange(queries, fileId, call));
    }
  }
  return [...byCaller.values()].sort(
    (a, b) =>
      a.item.file.localeCompare(b.item.file) || a.item.start - b.item.start,
  );
}

//#endregion
