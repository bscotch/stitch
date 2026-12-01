import {
  planDeletion,
  type Asset,
  type AssetDependency,
  type Deletion,
  type DeletionPlan,
} from '@bscotch/gamemaker-project';
import { codeDependenciesRequest } from '@bscotch/gml-language-server/protocol';
import type {
  SpriteSourceMatch,
  SpriteSourceSearch,
} from '@bscotch/sprite-source';
import vscode from 'vscode';
import type { StitchProject } from './extension.project.mjs';
import { showProgress } from './lib.mjs';
import { logger } from './log.mjs';
import {
  findSpriteSources,
  promptToDeleteSources,
} from './spriteSources.delete.mjs';
import { GameMakerFolder } from './tree.folder.mjs';
import {
  TreeAsset,
  TreeCode,
  TreeFilter,
  TreeRoomInstance,
  TreeSpriteFrame,
} from './tree.items.mjs';
import type { GameMakerTreeProvider } from './tree.mjs';

const deleteAnyway = 'Delete Anyway';
const deleteUnreferenced = 'Only Delete Non-Referenced Assets';

/** How many things to name in each of the confirmation's lists */
const maxListed = 10;

/** What's to be deleted from one project */
interface ProjectTargets {
  assets: Set<Asset>;
  folders: Set<string>;
  // Things in assets
  events: TreeCode[];
  frames: TreeSpriteFrame[];
  instances: TreeRoomInstance[];
}

interface ProjectDeletion {
  project: StitchProject;
  targets: ProjectTargets;
  plan: DeletionPlan;
  /** Whether references in code are known */
  checkedCode: boolean;
}

let isDeleting = false;

/**
 * Delete things in the asset tree. VSCode provides the clicked item (and the
 * selection, if there are others) when this is run from a context menu, but
 * not when it's run by a keybinding: then it's whatever is selected in the
 * tree. Can also be run on an item with an asset from another view.
 */
export async function handleDelete(
  tree: GameMakerTreeProvider,
  clicked?: unknown,
  selected?: unknown,
) {
  // (E.g. the hotkey was pressed again before the confirmation was shown)
  if (isDeleting) return;
  isDeleting = true;
  try {
    const items =
      clicked === undefined
        ? tree.view.selection
        : Array.isArray(selected) && selected.includes(clicked)
          ? (selected as unknown[])
          : [clicked];
    await tree.attempt(() =>
      deleteItems(tree, items, { confirm: clicked === undefined }),
    );
  } finally {
    isDeleting = false;
  }
}

async function deleteItems(
  tree: GameMakerTreeProvider,
  items: readonly unknown[],
  options: { confirm: boolean },
) {
  const filters = items.filter((i) => i instanceof TreeFilter);
  const deletions: ProjectDeletion[] = [];
  for (const [project, targets] of groupTargets(tree, items)) {
    deletions.push(await planProjectDeletion(project, targets));
  }

  const count =
    filters.length +
    sum(deletions, (d) => countDeletion(d.plan.all) + countParts(d.targets));
  if (!count) return;
  const isReferenced = deletions.some((d) => d.plan.referenced.size);
  let which: 'all' | 'unreferenced' = 'all';
  if (isReferenced || options.confirm || count > 1) {
    const choice = await confirmDeletion(deletions, filters);
    if (!choice) return;
    which = choice;
  }

  const searches = new Map<ProjectDeletion, SpriteSourceSearch>();
  for (const deletion of deletions) {
    const sprites = deletion.plan[which].assets.filter((a) =>
      a.isKind('sprites'),
    );
    if (!sprites.length) continue;
    searches.set(
      deletion,
      await findSpriteSources(
        deletion.project,
        sprites.map((a) => a.name),
      ),
    );
  }
  const withSources = await promptToDeleteSources(
    [...searches.values()],
    'deleted',
  );
  if (withSources === undefined) return;

  if (deletions.length) {
    await showProgress(async () => {
      for (const deletion of deletions) {
        const sources = withSources ? searches.get(deletion)?.matches : [];
        await applyDeletion(tree, deletion, which, sources);
      }
    }, 'Deleting...');
  }
  for (const filter of filters) tree.deleteFilter(filter);
  tree.rebuild();
}

/** Sort items into what should be deleted from each project */
function groupTargets(
  tree: GameMakerTreeProvider,
  items: readonly unknown[],
): Map<StitchProject, ProjectTargets> {
  const groups = new Map<StitchProject, ProjectTargets>();
  const targetsOf = (project: StitchProject) => {
    let targets = groups.get(project);
    if (!targets) {
      targets = {
        assets: new Set(),
        folders: new Set(),
        events: [],
        frames: [],
        instances: [],
      };
      groups.set(project, targets);
    }
    return targets;
  };
  // (Undefined if the asset no longer exists)
  const targetsOfAsset = (asset: Asset) => {
    const project = tree.workspace.getProjectOfAsset(asset);
    return project && targetsOf(project);
  };

  for (const item of items) {
    if (item instanceof GameMakerFolder) {
      // (Projects and the root can't be deleted)
      if (!item.isFolder || item.isRoot || !item.project) continue;
      targetsOf(item.project).folders.add(item.path);
    } else if (item instanceof TreeCode) {
      if (item.event) targetsOfAsset(item.asset)?.events.push(item);
    } else if (item instanceof TreeSpriteFrame) {
      targetsOfAsset(item.parent.asset)?.frames.push(item);
    } else if (item instanceof TreeRoomInstance) {
      targetsOfAsset(item.parent.asset)?.instances.push(item);
    } else if (item instanceof TreeFilter) {
      continue;
    } else {
      const asset = assetOf(item);
      if (asset) targetsOfAsset(asset)?.assets.add(asset);
    }
  }
  return groups;
}

/** The asset of a tree item (from any view) */
function assetOf(item: unknown): Asset | undefined {
  if (item instanceof TreeAsset) return item.asset;
  if (item && typeof item === 'object' && 'asset' in item) {
    return item.asset as Asset;
  }
  return undefined;
}

async function planProjectDeletion(
  project: StitchProject,
  targets: ProjectTargets,
): Promise<ProjectDeletion> {
  const { assets, folders } = targets;
  let plan = planDeletion(project.gm, { assets, folders });
  let checkedCode = true;
  if (plan.all.assets.length) {
    const dependencies = await listCodeDependencies(project);
    checkedCode = !!dependencies;
    // (The project may have changed while waiting)
    plan = planDeletion(project.gm, {
      assets,
      folders,
      dependencies: dependencies ?? [],
    });
  }
  // Things in assets that are to be deleted don't have to be deleted separately
  const all = new Set(plan.all.assets);
  return {
    project,
    plan,
    checkedCode,
    targets: {
      ...targets,
      events: targets.events.filter((e) => !all.has(e.asset)),
      frames: targets.frames.filter((f) => !all.has(f.parent.asset)),
      instances: targets.instances.filter((i) => !all.has(i.parent.asset)),
    },
  };
}

/** List the dependencies in a project's code, if possible */
async function listCodeDependencies(
  project: StitchProject,
): Promise<AssetDependency[] | undefined> {
  const { client } = project;
  if (!client) return;
  try {
    // (Waits for the project's code to be analyzed)
    const dependencies = await vscode.window.withProgress(
      { location: { viewId: 'bscotch-stitch-resources' } },
      () =>
        client.sendRequest<AssetDependency[] | null>(codeDependenciesRequest),
    );
    return dependencies ?? undefined;
  } catch (err) {
    logger.warn('Could not list the dependencies in code', err);
    return;
  }
}

async function confirmDeletion(
  deletions: ProjectDeletion[],
  filters: TreeFilter[],
): Promise<'all' | 'unreferenced' | undefined> {
  const all = deletions.flatMap((d) => d.plan.all.assets);
  const kept = deletions.flatMap((d) => d.plan.kept);
  const referenced = deletions.flatMap((d) => [...d.plan.referenced]);
  const parts = {
    events: deletions.flatMap((d) => d.targets.events),
    frames: deletions.flatMap((d) => d.targets.frames),
    instances: deletions.flatMap((d) => d.targets.instances),
  };
  const describe = (which: 'all' | 'unreferenced') =>
    listInWords([
      plural(
        sum(deletions, (d) => d.plan[which].folders.length),
        'folder',
      ),
      plural(
        sum(deletions, (d) => d.plan[which].assets.length),
        'asset',
      ),
      plural(parts.events.length, 'event'),
      plural(parts.frames.length, 'sprite frame'),
      plural(parts.instances.length, 'room instance'),
      plural(filters.length, 'filter'),
    ]);

  const names = [
    ...deletions.flatMap((d) => d.plan.all.folders.map((f) => `${f}/`)),
    ...all.map((a) => a.name),
    ...parts.events.map((e) => `${e.asset.name}: ${e.label}`),
    ...parts.frames.map((f) => `${f.parent.asset.name}: ${f.label}`),
    ...parts.instances.map((i) => `${i.parent.asset.name}: ${i.objectName}`),
    ...filters.map((f) => f.query),
  ];
  const paragraphs = [truncated(names).join(', ')];
  const hidden = all.filter((a) => !TreeAsset.lookup.has(a)).length;
  if (hidden) {
    paragraphs.push(
      `This includes ${plural(hidden, 'asset')} hidden by the filter.`,
    );
  }
  const unreferenced = describe('unreferenced');
  if (referenced.length) {
    const lines = referenced.map(
      ([asset, users]) =>
        `${asset.name} ← ${truncated(users.map((u) => u.name)).join(', ')}`,
    );
    paragraphs.push(
      [
        'Some are used by assets that are not being deleted:',
        ...truncated(lines),
      ].join('\n'),
    );
    if (unreferenced) {
      const indirect = kept.length - referenced.length;
      const including = indirect
        ? ` (including ${indirect} only used by others that would be kept)`
        : '';
      paragraphs.push(
        `"${deleteUnreferenced}" would delete ${unreferenced}, and keep ${plural(kept.length, 'asset')}${including} and the folders containing them.`,
      );
    }
  }
  if (deletions.some((d) => !d.checkedCode)) {
    paragraphs.push(
      'Code could not be checked for references, so there may be more.',
    );
  }
  if (deletions.length) paragraphs.push('This cannot be undone.');

  const buttons = !referenced.length
    ? ['Delete']
    : unreferenced
      ? [deleteAnyway, deleteUnreferenced]
      : [deleteAnyway];
  const choice = await vscode.window.showWarningMessage(
    `Delete ${describe('all')}?`,
    { modal: true, detail: paragraphs.join('\n\n') },
    ...buttons,
  );
  if (!choice) return;
  return choice === deleteUnreferenced ? 'unreferenced' : 'all';
}

async function applyDeletion(
  tree: GameMakerTreeProvider,
  { project, targets, plan }: ProjectDeletion,
  which: 'all' | 'unreferenced',
  sources: SpriteSourceMatch[] = [],
) {
  const { gm } = project;
  for (const { asset, event } of targets.events) {
    await tree.attempt(() => gm.deleteObjectEvent(asset, event!));
  }
  const frameIds = new Map<Asset<'sprites'>, string[]>();
  for (const { parent, frameId } of targets.frames) {
    const ids = frameIds.get(parent.asset) ?? [];
    frameIds.set(parent.asset, [...ids, frameId]);
  }
  for (const [sprite, ids] of frameIds) {
    await tree.attempt(() => gm.deleteSpriteFrames(sprite, ids));
  }
  for (const { parent, instanceId } of targets.instances) {
    await tree.attempt(() => gm.removeRoomInstance(parent.asset, instanceId));
  }
  const { assets, folders } = plan[which];
  if (assets.length || folders.length) {
    await tree.attempt(() =>
      tree.workspace.deleteAssets(project, assets, folders, sources),
    );
  }
}

function countDeletion({ assets, folders }: Deletion): number {
  return assets.length + folders.length;
}

function countParts({ events, frames, instances }: ProjectTargets): number {
  return events.length + frames.length + instances.length;
}

function sum<T>(items: T[], count: (item: T) => number): number {
  return items.reduce((total, item) => total + count(item), 0);
}

/** E.g. `2 assets`, or an empty string if there are none */
function plural(count: number, noun: string): string {
  return count ? `${count} ${noun}${count === 1 ? '' : 's'}` : '';
}

/** E.g. `a, b and c`, leaving out empty strings */
function listInWords(parts: string[]): string {
  const words = parts.filter(Boolean);
  const last = words.pop() ?? '';
  return words.length ? `${words.join(', ')} and ${last}` : last;
}

function truncated(items: string[]): string[] {
  if (items.length <= maxListed) return items;
  return [...items.slice(0, maxListed), `and ${items.length - maxListed} more`];
}
