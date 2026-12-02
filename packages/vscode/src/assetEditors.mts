/**
 * What the asset editors (for sprites and sounds) have in common: saving the
 * edits made in their views, and the actions they offer.
 */
import {
  groupKindOf,
  listGroupNames,
  type Asset,
  type GameMakerProject,
} from '@bscotch/gamemaker-project';
import type { YyData } from '@bscotch/yy';
import type { AssetEditorAction } from '@local-vscode/shared';
import vscode from 'vscode';
import {
  applyToAsset,
  openAssignment,
  promptForNewGroup,
} from './extension.groups.mjs';
import type { StitchWorkspace } from './extension.workspace.mjs';
import { logger, showErrorMessage } from './log.mjs';

/** The kinds of assets that have editors */
export type EditableKind = 'sprites' | 'sounds';

export interface AssetEditsOptions<K extends EditableKind, Changes> {
  workspace: StitchWorkspace;
  /** The changes that would actually change the asset */
  findActualChanges: (yy: YyData<K>, changes: Changes) => Changes;
  /**
   * Change the asset's yy data.
   * @throws (before changing anything) if any of the changes are invalid
   */
  applyChanges: (
    yy: YyData<K>,
    changes: Changes,
    context: { gm: GameMakerProject; asset: Asset<K> },
  ) => void;
  /** Called once an edit has been handled, whether or not it was saved */
  onHandled: (asset: Asset<K>, edit: number) => void | Promise<void>;
}

/**
 * The edits made in an editor's view. They're saved shortly after they're
 * made (so that quick successive edits are combined), one at a time.
 */
export class AssetEdits<K extends EditableKind, Changes extends object> {
  protected pending:
    | {
        asset: Asset<K>;
        edit: number;
        changes: Changes;
        timeout: NodeJS.Timeout;
      }
    | undefined;
  protected saving: Promise<void> = Promise.resolve();

  constructor(protected readonly options: AssetEditsOptions<K, Changes>) {}

  /** Add an edit, identified by `edit`, to be saved soon */
  add(asset: Asset<K>, edit: number, changes: Changes) {
    if (this.pending?.asset !== asset) this.flush();
    clearTimeout(this.pending?.timeout);
    const timeout = setTimeout(() => this.flush(), 50);
    changes = { ...this.pending?.changes, ...changes };
    this.pending = { asset, edit, changes, timeout };
  }

  /** Start saving the pending edits (if any) now */
  flush() {
    if (!this.pending) return;
    const { asset, edit, changes, timeout } = this.pending;
    clearTimeout(timeout);
    this.pending = undefined;
    this.saving = this.saving.then(() => this.save(asset, edit, changes));
  }

  /** Save the pending edits, and wait until all edits have been saved */
  async settle() {
    this.flush();
    await this.saving;
  }

  protected async save(asset: Asset<K>, edit: number, changes: Changes) {
    const { workspace, findActualChanges, applyChanges, onHandled } =
      this.options;
    const actual = findActualChanges(asset.yy, changes);
    if (Object.keys(actual).length) {
      try {
        const gm = workspace.getProjectOfAsset(asset)?.gm;
        await gm?.updateYy(asset, (yy) =>
          applyChanges(yy, actual, { gm, asset }),
        );
      } catch (error) {
        logger.error(error);
        void showErrorMessage(
          `Could not save the changes to ${asset.name}. ${(error as Error).message}`,
        );
      }
    }
    await onHandled(asset, edit);
  }
}

/**
 * Do one of the things that all asset editors offer.
 * Returns whether the asset may have changed.
 */
export async function runAssetEditorAction(
  workspace: StitchWorkspace,
  asset: Asset<EditableKind>,
  kind: AssetEditorAction,
): Promise<boolean> {
  const project = workspace.getProjectOfAsset(asset);
  const groupKind = groupKindOf(asset.kind);
  if (!project || !groupKind) return false;
  switch (kind) {
    case 'reveal':
      if (!workspace.tree?.reveal(asset)) {
        void vscode.window.showWarningMessage(
          `"${asset.name}" isn't in the resource tree. It may be hidden by a filter.`,
        );
      }
      return false;
    case 'open-assignment': {
      const assignment = project.gm.getGroupAssignment(asset);
      if (assignment) {
        await openAssignment(project, assignment.kind, assignment.folder);
      }
      return false;
    }
    case 'fix-group':
      await applyToAsset(project, asset);
      return true;
    case 'new-group':
      try {
        const names = listGroupNames(project.yyp, groupKind);
        const name = await promptForNewGroup(groupKind, names);
        // (The config may have changed in the meantime)
        if (name && !project.gm.getGroupAssignment(asset)) {
          await project.gm.setGroup(asset, name);
        }
      } catch (error) {
        logger.error(error);
        void showErrorMessage(error as Error);
      }
      return true;
  }
}
