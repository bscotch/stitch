/**
 * Telling real projects apart from other `.yyp` files found by a search.
 */
import type { Dirent } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

export type YypKind =
  /** A project that isn't inside another project's folder */
  | 'project'
  /** A prefab, stored in a project's `prefabs/` folder */
  | 'prefab'
  /** Any other `.yyp` inside another project's folder (e.g. a copy, or test data) */
  | 'nested';

export interface ClassifiedYyp {
  /** The path, as given */
  path: string;
  kind: YypKind;
}

/**
 * Classify `.yyp` files found by searching (e.g. a workspace), so that only
 * real projects are offered to the user:
 * - A `.yyp` in a subfolder of a `prefabs` folder is a prefab. GameMaker
 *   stores prefabs in the `prefabs/` folder of the projects that use them.
 * - Any other `.yyp` inside the folder of another `.yyp` is nested.
 * - Everything else is a project.
 *
 * Projects don't have to be at the root of the searched folder: a project in
 * a subfolder of a repository is still a project.
 */
export function classifyYypPaths(paths: readonly string[]): ClassifiedYyp[] {
  const normalize = (p: string) =>
    path.resolve(p).split(path.sep).join('/').toLowerCase();
  const dirs = paths.map((p) => path.posix.dirname(normalize(p)));
  return paths.map((original, i) => {
    const dir = dirs[i];
    const segments = dir.split('/');
    const isInsideAnother = dirs.some(
      (other, j) => j !== i && other !== dir && dir.startsWith(`${other}/`),
    );
    // GameMaker's layout is `prefabs/<name>/<name>.yyp`
    const inPrefabsFolder = segments.at(-2) === 'prefabs';
    const kind: YypKind = inPrefabsFolder
      ? 'prefab'
      : isInsideAnother
        ? 'nested'
        : 'project';
    return { path: original, kind };
  });
}

/** Folders never searched for projects */
const skippedFolders = new Set(['node_modules', 'prefabs', '.git']);

/**
 * List all yyp files that are immediate children of `dir`.
 */
async function yypFilesIn(dir: string): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.yyp'))
    .map((e) => path.join(dir, e.name))
    .sort();
}

/**
 * Find the projects in a folder and its subfolders (up to `maxDepth` deep),
 * without searching inside projects' own folders or hidden folders.
 * Returns the `.yyp` paths, sorted.
 */
export async function findProjects(
  dir: string,
  options: { maxDepth?: number } = {},
): Promise<string[]> {
  const maxDepth = options.maxDepth ?? 4;
  const found: string[] = [];
  const visit = async (current: string, depth: number) => {
    const yyps = await yypFilesIn(current);
    if (yyps.length) {
      found.push(...yyps);
      return;
    }
    if (depth >= maxDepth) return;
    let entries: Dirent[];
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    await Promise.all(
      entries
        .filter(
          (e) =>
            e.isDirectory() &&
            !e.name.startsWith('.') &&
            !skippedFolders.has(e.name.toLowerCase()),
        )
        .map((e) => visit(path.join(current, e.name), depth + 1)),
    );
  };
  await visit(path.resolve(dir), 0);
  return found.sort();
}

/**
 * Find the project that a path is part of: the nearest `.yyp` in the
 * path's folder or any folder above it (skipping prefabs). Returns
 * `undefined` if there isn't exactly one `.yyp` in the nearest folder that
 * has any.
 */
export async function findProjectContaining(
  fileOrDir: string,
): Promise<string | undefined> {
  let current = path.resolve(fileOrDir);
  if (current.toLowerCase().endsWith('.yyp')) return current;
  while (true) {
    const yyps = await yypFilesIn(current);
    const isPrefab = path.basename(path.dirname(current)) === 'prefabs';
    if (yyps.length && !isPrefab) {
      return yyps.length === 1 ? yyps[0] : undefined;
    }
    const parent = path.dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

/**
 * Find the one project to use for a path: the project the path is part
 * of, or else the only project found below it. Throws if there are none,
 * or more than one to choose from.
 */
export async function resolveProject(fileOrDir: string): Promise<string> {
  const above = await findProjectContaining(fileOrDir);
  if (above) return above;
  const resolved = path.resolve(fileOrDir);
  // (Prefabs and nested projects aren't found, since their folders aren't searched)
  const below = await findProjects(resolved);
  if (below.length === 1) return below[0];
  if (!below.length) {
    throw new Error(`No GameMaker project (.yyp file) found in ${resolved}`);
  }
  throw new Error(
    `Multiple GameMaker projects found in ${resolved}. Specify one of:\n${below
      .map((p) => `  ${path.relative(resolved, p)}`)
      .join('\n')}`,
  );
}
