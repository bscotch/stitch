import type {
  ApplyGroupAssignmentsOptions,
  Asset,
} from '@bscotch/gamemaker-project';
import { stitchConfig } from './config.mjs';
import type { StitchProject } from './extension.project.mjs';
import { logger, showErrorMessage } from './log.mjs';

/** How long to collect changed assets before updating their groups */
const autoAssignDelay = 200;

/**
 * Move a project's sprites and sounds into the texture and audio groups
 * assigned by its Stitch config, reporting any that could not be updated.
 * Returns the number of assets changed.
 */
export async function applyGroupAssignments(
  project: StitchProject,
  options?: ApplyGroupAssignmentsOptions,
): Promise<number> {
  const { changed, failed } = await project.gm.applyGroupAssignments(options);
  for (const asset of changed) logger.info('Updated group of', asset.name);
  for (const { asset, error } of failed) {
    logger.error(`Could not update the group of ${asset.name}`, error);
  }
  if (failed.length) {
    void showErrorMessage(
      `Could not update the groups of ${failed.length} asset(s): ${failed
        .slice(0, 5)
        .map((f) => f.asset.name)
        .join(
          ', ',
        )}${failed.length > 5 ? ', ...' : ''}. See the Stitch output for details.`,
    );
  }
  return changed.length;
}

/**
 * Keeps a project's sprites and sounds in their assigned texture and audio
 * groups (if that's enabled in the settings) as they're added, moved, or
 * otherwise changed.
 *
 * Changes to the config don't cause updates, since it may be mid-edit.
 *
 * (New assets created with Stitch are put in their assigned groups when
 * they're created, whether or not this is enabled.)
 */
export class GroupAutoAssigner {
  protected readonly pending = new Set<Asset>();
  protected timer?: NodeJS.Timeout;
  protected readonly unsubscribe: (() => void)[];

  constructor(readonly project: StitchProject) {
    this.unsubscribe = [
      project.gm.on('assetAdded', (asset) => this.add(asset)),
      project.gm.on('assetChanged', (asset, change) => {
        if (change.yy) this.add(asset);
      }),
    ];
  }

  /** Update every asset */
  async updateAll(): Promise<number> {
    if (!stitchConfig.autoAssignGroups) return 0;
    return await this.update();
  }

  /** Don't update an asset because of its changes so far */
  ignoreChanges(asset: Asset) {
    this.pending.delete(asset);
  }

  dispose() {
    clearTimeout(this.timer);
    this.pending.clear();
    for (const unsubscribe of this.unsubscribe) unsubscribe();
  }

  protected add(asset: Asset) {
    if (!stitchConfig.autoAssignGroups) return;
    if (!asset.isKind('sprites') && !asset.isKind('sounds')) return;
    this.pending.add(asset);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const assets = [...this.pending];
      this.pending.clear();
      // (The setting may have changed in the meantime)
      if (assets.length && stitchConfig.autoAssignGroups) {
        void this.update(assets);
      }
    }, autoAssignDelay);
  }

  protected async update(assets?: Asset[]): Promise<number> {
    try {
      return await applyGroupAssignments(this.project, { assets });
    } catch (err) {
      logger.error('Could not update texture and audio groups', err);
      return 0;
    }
  }
}
