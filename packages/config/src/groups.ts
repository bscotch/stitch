import { jsonSchemaUrl, type StitchConfigInput } from './schema.ts';

export type GroupKind = 'texture' | 'audio';
export const groupKinds = ['texture', 'audio'] as const;

export interface GroupAssignment {
  /** The assigned folder, normalized to `my/folder` form */
  folder: string;
  group: string;
}

/** The name of the config field that has the assignments for a kind of group */
export function groupAssignmentsField(kind: GroupKind) {
  return `${kind}GroupAssignments` as const;
}

/** Normalize an asset-tree folder to `my/folder` form (the root is `''`) */
export function normalizeGroupFolder(folder: string): string {
  return folder
    .split(/[\\/]+/)
    .filter(Boolean)
    .join('/');
}

/** Lowercased, normalized folder, for comparisons */
function folderKey(folder: string): string {
  return normalizeGroupFolder(folder).toLowerCase();
}

/**
 * A config's group assignments, most specific first. Entries for the root
 * folder are not allowed (that's what default groups are for), so they're
 * left out.
 */
export function listGroupAssignments(
  kind: GroupKind,
  config: StitchConfigInput,
): GroupAssignment[] {
  return Object.entries(config[groupAssignmentsField(kind)] ?? {})
    .map(([folder, group]) => ({ folder: normalizeGroupFolder(folder), group }))
    .filter(({ folder, group }) => folder && group)
    .sort((a, b) => b.folder.length - a.folder.length);
}

/**
 * Find the group assignment that applies to assets in a folder, if any: the
 * most specific one for that folder or one of its parents.
 */
export function findGroupAssignment(
  kind: GroupKind,
  folder: string,
  config: StitchConfigInput,
): GroupAssignment | undefined {
  const target = `${folderKey(folder)}/`;
  return listGroupAssignments(kind, config).find((a) =>
    target.startsWith(`${folderKey(a.folder)}/`),
  );
}

/**
 * Find a group's existing name, preferring an exact match but ignoring case
 * otherwise.
 */
export function findGroupName(
  existing: Iterable<string>,
  name: string,
): string | undefined {
  const names = [...existing];
  return (
    names.find((n) => n === name) ??
    names.find((n) => n.toLowerCase() === name.toLowerCase())
  );
}

export interface JsonPropertyLocation {
  name: string;
  /** Offset of the property name's opening quote */
  start: number;
  valueStart: number;
  valueEnd: number;
}

/**
 * Find the top-level properties of a JSON object's source text. Tolerates
 * invalid JSON (e.g. while it's being edited), in which case results are
 * best-effort.
 */
export function locateJsonProperties(text: string): JsonPropertyLocation[] {
  const properties: JsonPropertyLocation[] = [];
  let depth = 0;
  let name: { value: string; start: number } | undefined;
  let inValue = false;
  let current: JsonPropertyLocation | undefined;
  const tokens = /"(?:[^"\\\r\n]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g;
  for (const match of text.matchAll(tokens)) {
    const [token] = match;
    const end = match.index + token.length;
    if (depth === 1 && !inValue) {
      if (token.startsWith('"')) {
        try {
          name = { value: JSON.parse(token) as string, start: match.index };
        } catch {
          name = undefined;
        }
      } else if (token === ':' && name) {
        inValue = true;
        current = undefined;
      } else if (token === '}') {
        depth--;
      }
      continue;
    }
    if (depth === 1 && (token === ',' || token === '}')) {
      // The end of a property
      inValue = false;
      name = undefined;
      if (token === '}') depth--;
      continue;
    }
    if (inValue && name) {
      if (!current) {
        current = {
          name: name.value,
          start: name.start,
          valueStart: match.index,
          valueEnd: end,
        };
        properties.push(current);
      }
      current.valueEnd = end;
    }
    if (token === '{' || token === '[') depth++;
    else if (token === '}' || token === ']') depth--;
  }
  return properties;
}

/**
 * Find a folder's group assignment in a config file's source text. Like
 * {@link locateJsonProperties}, tolerates invalid JSON.
 */
export function locateGroupAssignment(
  text: string,
  kind: GroupKind,
  folder: string,
): JsonPropertyLocation | undefined {
  // (If there are duplicates, the last is the one that counts)
  const field = locateJsonProperties(text)
    .filter((p) => p.name === groupAssignmentsField(kind))
    .at(-1);
  if (!field) return undefined;
  const offset = field.valueStart;
  const entries = locateJsonProperties(text.slice(offset, field.valueEnd));
  const target = normalizeGroupFolder(folder);
  const found =
    entries.filter((p) => normalizeGroupFolder(p.name) === target).at(-1) ??
    entries.find((p) => folderKey(p.name) === folderKey(target));
  return (
    found && {
      name: found.name,
      start: found.start + offset,
      valueStart: found.valueStart + offset,
      valueEnd: found.valueEnd + offset,
    }
  );
}

/**
 * Change one kind of group assignments in a config file's source text,
 * leaving everything else in the file (including its formatting) as it is.
 * If the text is empty, the source of a new config is returned.
 *
 * @throws if the text isn't a valid JSON object
 */
function editAssignments(
  text: string,
  kind: GroupKind,
  edit: (entries: [folder: string, group: string][]) => [string, string][],
): string {
  const source = text.trim()
    ? text
    : `${JSON.stringify({ $schema: jsonSchemaUrl }, null, 2)}\n`;
  const config = JSON.parse(source) as Record<string, unknown>;
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('The Stitch config must be a JSON object');
  }
  const field = groupAssignmentsField(kind);
  const before = Object.entries(
    (config[field] ?? {}) as Record<string, string>,
  );
  const after = edit(before.map(([folder, group]) => [folder, group]));
  if (JSON.stringify(before) === JSON.stringify(after)) return text;

  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const indent = source.match(/^\s*\{\s*?\n([ \t]+)"/)?.[1] ?? '  ';
  const value = JSON.stringify(Object.fromEntries(after), null, indent)
    .split('\n')
    .join(eol + indent);

  const properties = locateJsonProperties(source);
  // (If there are duplicates, the last is the one that counts)
  const existing = properties.filter((p) => p.name === field).at(-1);
  if (existing) {
    return (
      source.slice(0, existing.valueStart) +
      value +
      source.slice(existing.valueEnd)
    );
  }
  const property = `${eol}${indent}${JSON.stringify(field)}: ${value}`;
  const last = properties.at(-1);
  if (last) {
    return (
      source.slice(0, last.valueEnd) +
      `,${property}` +
      source.slice(last.valueEnd)
    );
  }
  const open = source.indexOf('{');
  const close = source.lastIndexOf('}');
  return source.slice(0, open + 1) + property + eol + source.slice(close);
}

/**
 * Given a config file's source text, assign a folder to a group (or, without
 * a group, remove its assignment). Returns the new source text.
 */
export function setGroupAssignmentInSource(
  text: string,
  kind: GroupKind,
  folder: string,
  group: string | undefined,
): string {
  const normalized = normalizeGroupFolder(folder);
  if (!normalized) {
    throw new Error(
      'Cannot assign groups to the root folder. Use the default groups for that.',
    );
  }
  const target = folderKey(normalized);
  return editAssignments(text, kind, (entries) => {
    const result: [string, string][] = [];
    let found = false;
    for (const [key, value] of entries) {
      if (folderKey(key) !== target) {
        result.push([key, value]);
      } else if (group && !found) {
        // Replace in place, dropping any duplicates
        found = true;
        result.push([key, group]);
      }
    }
    if (group && !found) result.push([normalized, group]);
    return result;
  });
}

/**
 * Given a config file's source text, update its group assignments for a
 * folder that was renamed or moved, along with its subfolders. If there's
 * already an assignment for the new folder, that one is kept.
 * Returns the new source text.
 */
export function renameGroupFolderInSource(
  text: string,
  from: string,
  to: string,
): string {
  const fromKey = folderKey(from);
  const target = normalizeGroupFolder(to);
  if (!text.trim() || !fromKey || !target) return text;
  for (const kind of groupKinds) {
    text = editAssignments(text, kind, (entries) => {
      const isMoving = (folder: string) =>
        `${folderKey(folder)}/`.startsWith(`${fromKey}/`);
      const taken = new Set(
        entries.filter(([f]) => !isMoving(f)).map(([f]) => folderKey(f)),
      );
      const result: [string, string][] = [];
      for (const [folder, group] of entries) {
        if (!isMoving(folder)) {
          result.push([folder, group]);
          continue;
        }
        const rest = normalizeGroupFolder(folder).slice(fromKey.length);
        const moved = target + rest;
        if (taken.has(folderKey(moved))) continue;
        taken.add(folderKey(moved));
        result.push([moved, group]);
      }
      return result;
    });
  }
  return text;
}
