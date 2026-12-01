import type { Asset } from './asset.ts';
import { listYyDependencies, type AssetDependency } from './import.ts';
import type { GameMakerProject } from './project.ts';
import { folderPathToPosix, key } from './util.ts';

export interface DeletionTargets {
  assets?: Iterable<Asset>;
  /** Folders to delete, along with all assets in them */
  folders?: Iterable<string>;
  /**
   * Extra dependencies, such as code dependencies found by a code-aware
   * layer. Dependencies found in yy files are added automatically.
   */
  dependencies?: Iterable<AssetDependency>;
}

/** What to pass to {@link GameMakerProject.deleteAssets} */
export interface Deletion {
  assets: Asset[];
  /** The root-most folders to delete */
  folders: string[];
}

export interface DeletionPlan {
  /** Everything that was targeted */
  all: Deletion;
  /**
   * What can be deleted without breaking any references. Leaves out the
   * assets in `kept`, and the folders they're in.
   */
  unreferenced: Deletion;
  /** The targeted assets that are used by assets that aren't targeted */
  referenced: Map<Asset, Asset[]>;
  /**
   * The targeted assets that aren't in `unreferenced`: those in `referenced`,
   * and any targeted assets that they use (directly or not).
   */
  kept: Asset[];
}

/**
 * Plan a deletion: which assets and folders would be deleted, and which of
 * them are used by what would remain. Doesn't change anything.
 */
export function planDeletion(
  project: GameMakerProject,
  targets: DeletionTargets,
): DeletionPlan {
  const folders = rootMostFolders(targets.folders ?? []);
  const doomed = new Set<Asset>();
  for (const asset of targets.assets ?? []) {
    if (project.getAsset(asset)) doomed.add(asset);
  }
  for (const folder of folders) {
    for (const asset of project.listAssetsInFolder(folder, {
      recursive: true,
    })) {
      doomed.add(asset);
    }
  }

  const uses = new Map<Asset, Set<Asset>>();
  const referenced = new Map<Asset, Asset[]>();
  for (const dep of [
    ...listYyDependencies(project),
    ...(targets.dependencies ?? []),
  ]) {
    const user = project.getAsset(dep.requiredBy.name);
    const used = project.getAsset(dep.requirement.name);
    if (!user || !used || user === used || !doomed.has(used)) continue;
    if (!uses.has(user)) uses.set(user, new Set());
    if (uses.get(user)!.has(used)) continue;
    uses.get(user)!.add(used);
    if (doomed.has(user)) continue;
    if (!referenced.has(used)) referenced.set(used, []);
    referenced.get(used)!.push(user);
  }

  // Whatever's kept can itself use other targets, so those are kept too
  const kept = new Set(referenced.keys());
  // (Assets added to a set while iterating it are also visited)
  for (const asset of kept) {
    for (const used of uses.get(asset) ?? []) kept.add(used);
  }

  const keepsFolder = (folder: string) =>
    [...kept].some((asset) => asset.isInFolder(folder));
  const unreferencedFolders = folders.flatMap((folder) =>
    keepsFolder(folder)
      ? project.folders.filter((f) => isInFolder(f, folder) && !keepsFolder(f))
      : [folder],
  );

  return {
    all: { assets: [...doomed], folders },
    unreferenced: {
      assets: [...doomed].filter((a) => !kept.has(a)),
      folders: rootMostFolders(unreferencedFolders),
    },
    referenced,
    kept: [...kept],
  };
}

function isInFolder(folder: string, parent: string): boolean {
  return (
    key(folder) === key(parent) || key(folder).startsWith(`${key(parent)}/`)
  );
}

/** Leave out duplicates, and folders that are in other listed folders */
function rootMostFolders(folders: Iterable<string>): string[] {
  const roots: string[] = [];
  const posix = [...folders].map((f) => folderPathToPosix(f));
  for (const folder of posix.sort((a, b) => a.length - b.length)) {
    if (!roots.some((root) => isInFolder(folder, root))) roots.push(folder);
  }
  return roots;
}
