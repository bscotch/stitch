/**
 * Selecting a project's GML files by asset, asset-tree group or file path,
 * shared by commands that take a list of things to work on.
 */
import type { GameMakerProject } from '@bscotch/gamemaker-project';
import path from 'node:path';
import { CliError } from './context.ts';

/** A GML file of a project */
export interface ProjectGmlFile {
  /** Absolute path */
  path: string;
  /** The name of the asset the file belongs to */
  asset?: string;
}

/** Normalize an asset-tree group path (`Scripts\Utils/` -> `scripts/utils`) */
function groupKey(group: string): string {
  return group
    .replace(/[\\/]+/g, '/')
    .replace(/^\/|\/$/g, '')
    .toLowerCase();
}

/**
 * Turn filters into a test of whether a file was asked for. A filter matches
 * a file if it's the name of the file's asset, an asset-tree group containing
 * that asset (directly or in a subgroup), or the file itself (as an absolute
 * path, or relative to the working directory).
 *
 * @throws {CliError} if a filter matches none of these
 */
export function gmlFileFilter(
  project: GameMakerProject,
  files: readonly ProjectGmlFile[],
  filters: readonly string[],
): (file: ProjectGmlFile) => boolean {
  const groups = new Set(project.folders.map(groupKey));
  const paths = new Set(files.map((f) => f.path.toLowerCase()));
  const assetNames = new Set<string>();
  const groupKeys: string[] = [];
  const filePaths = new Set<string>();
  const unknown: string[] = [];
  for (const filter of filters) {
    const asset = project.getAsset(filter);
    const group = groupKey(filter);
    const file = path.resolve(filter).toLowerCase();
    if (asset) assetNames.add(asset.name.toLowerCase());
    if (groups.has(group)) groupKeys.push(group);
    if (paths.has(file)) filePaths.add(file);
    if (!asset && !groups.has(group) && !paths.has(file)) unknown.push(filter);
  }
  if (unknown.length) {
    throw new CliError(
      `Not an asset, asset-tree group or project GML file: ${unknown.join(', ')}`,
    );
  }
  return (file) => {
    if (filePaths.has(file.path.toLowerCase())) return true;
    const asset = file.asset ? project.getAsset(file.asset) : undefined;
    if (!asset) return false;
    if (assetNames.has(asset.name.toLowerCase())) return true;
    const folder = groupKey(asset.folder);
    return groupKeys.some((g) => folder === g || folder.startsWith(`${g}/`));
  };
}
