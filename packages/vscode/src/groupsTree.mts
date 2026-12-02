import type { Asset, GroupSummary } from '@bscotch/gamemaker-project';
import { groupKinds, type GroupKind } from '@bscotch/stitch-config';
import vscode from 'vscode';
import { stitchEvents } from './events.mjs';
import {
  applyAll,
  openAssignment,
  removeAssignment,
} from './extension.groups.mjs';
import type { StitchProject } from './extension.project.mjs';
import type { StitchWorkspace } from './extension.workspace.mjs';
import { getAssetIcon } from './icons.mjs';
import { registerCommand } from './lib.mjs';
import { StitchTreeItemBase } from './tree.base.mjs';
import { assetMainFile } from './tree.items.mjs';

/** How long to wait for more changes before refreshing */
const refreshDelay = 100;

export type GroupsTreeItem = GroupItem | GroupFolderItem | GroupAssetItem;

// (The items' context values are different from those of the asset tree's
// items, so that they don't get the same context menus.)

/** A texture or audio group */
export class GroupItem extends StitchTreeItemBase<'group'> {
  override readonly kind = 'group';
  readonly parent = undefined;
  readonly children: (GroupFolderItem | GroupAssetItem)[];

  constructor(
    readonly project: StitchProject,
    readonly groupKind: GroupKind,
    readonly group: GroupSummary,
  ) {
    super(group.name ?? '(none)');
    this.contextValue = this.kind;
    // (Like all of the IDs, so that items stay expanded when they're recreated)
    this.id = JSON.stringify([groupKind, project.name, group.name ?? null]);
    this.children = [
      ...group.misassigned.map(
        ({ asset, expected }) => new GroupAssetItem(this, asset, expected),
      ),
      ...group.unassigned.map((asset) => new GroupAssetItem(this, asset)),
      ...group.assignments.map(
        ({ folder, assets }) => new GroupFolderItem(this, folder, assets),
      ),
    ];
    this.collapsibleState = this.children.length
      ? vscode.TreeItemCollapsibleState.Collapsed
      : vscode.TreeItemCollapsibleState.None;

    const count =
      group.misassigned.length +
      group.unassigned.length +
      group.assignments.reduce((sum, { assets }) => sum + assets.length, 0);
    const noun = groupKind === 'texture' ? 'sprite' : 'sound';
    const details = [`${count} ${noun}${count === 1 ? '' : 's'}`];
    if (group.misassigned.length) {
      details.push(`${group.misassigned.length} misassigned`);
    }
    if (group.name === undefined) {
      this.tooltip = `The ${noun}s that aren't in any ${groupKind} group`;
    } else if (!group.exists) {
      details.push('not in the project');
      this.tooltip = `The project has no ${groupKind} group named "${group.name}". If the Stitch config assigns any folders to it, it's created when assignments are applied.`;
    }
    this.description = details.join(', ');
    this.setBaseIcon(groupKind === 'texture' ? 'layers' : 'unmute');
  }
}

/** A folder that the Stitch config assigns to a group */
export class GroupFolderItem extends StitchTreeItemBase<'group-folder'> {
  override readonly kind = 'group-folder';
  readonly children: GroupAssetItem[];

  constructor(
    readonly parent: GroupItem,
    readonly folder: string,
    assets: Asset[],
  ) {
    super(folder);
    this.contextValue = this.kind;
    this.id = JSON.stringify([parent.id, 'folder', folder]);
    this.children = assets.map((asset) => new GroupAssetItem(this, asset));
    this.collapsibleState = assets.length
      ? vscode.TreeItemCollapsibleState.Collapsed
      : vscode.TreeItemCollapsibleState.None;
    this.description = `${assets.length}`;
    this.tooltip = `The Stitch config assigns this folder to the ${parent.groupKind} group "${parent.group.name}"`;
    this.setBaseIcon('folder');
  }

  get project() {
    return this.parent.project;
  }

  get groupKind() {
    return this.parent.groupKind;
  }
}

/** A sprite or sound in a group */
export class GroupAssetItem extends StitchTreeItemBase<'group-asset'> {
  override readonly kind = 'group-asset';

  constructor(
    readonly parent: GroupItem | GroupFolderItem,
    readonly asset: Asset,
    /** If it's misassigned, the name of the group that it should be in */
    readonly expected?: string,
  ) {
    super(asset.name);
    this.contextValue = this.kind;
    this.id = JSON.stringify([parent.id, 'asset', asset.name]);
    this.collapsibleState = vscode.TreeItemCollapsibleState.None;
    this.command = asset.isKind('sprites')
      ? {
          command: 'stitch.assets.editSprite',
          title: 'Edit Sprite',
          arguments: [this],
        }
      : asset.isKind('sounds')
        ? {
            command: 'stitch.assets.editSound',
            title: 'Edit Sound',
            arguments: [this],
          }
        : {
            command: 'vscode.open',
            title: 'Open',
            arguments: [vscode.Uri.file(assetMainFile(asset))],
          };
    if (expected === undefined) {
      this.iconPath = getAssetIcon(asset.kind, asset);
    } else {
      this.iconPath = new vscode.ThemeIcon(
        'error',
        new vscode.ThemeColor('list.errorForeground'),
      );
      this.description = `should be in ${expected}`;
      this.tooltip = `The Stitch config assigns "${asset.folder}" to the group "${expected}", but this is in a different group.`;
    }
  }
}

/** Shows a project's texture or audio groups, and what's in them */
export class GroupsTree implements vscode.TreeDataProvider<GroupsTreeItem> {
  readonly view: vscode.TreeView<GroupsTreeItem>;
  /** The project last shown */
  protected project: StitchProject | undefined;
  protected timer: NodeJS.Timeout | undefined;
  protected readonly changeEmitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changeEmitter.event;

  constructor(
    readonly workspace: StitchWorkspace,
    readonly groupKind: GroupKind,
  ) {
    this.view = vscode.window.createTreeView(
      `bscotch-stitch-${groupKind}-groups`,
      { treeDataProvider: this },
    );
    const assetKind = groupKind === 'texture' ? 'sprites' : 'sounds';
    stitchEvents.on('project-changed', () => this.refresh());
    stitchEvents.on('config-changed', () => this.refresh());
    stitchEvents.on('asset-changed', (asset) => {
      if (asset.isKind(assetKind)) this.refresh();
    });
  }

  /** Update the tree soon (since changes often come in bursts) */
  refresh() {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      this.changeEmitter.fire();
    }, refreshDelay);
  }

  getTreeItem(element: GroupsTreeItem): vscode.TreeItem {
    return element;
  }

  getParent(element: GroupsTreeItem): GroupsTreeItem | undefined {
    return element.parent;
  }

  getChildren(element?: GroupsTreeItem): GroupsTreeItem[] {
    if (element) return 'children' in element ? element.children : [];
    const project = this.workspace.getActiveProject();
    this.project = project;
    const groups = project?.gm.listGroups(this.groupKind) ?? [];
    void vscode.commands.executeCommand(
      'setContext',
      `stitch.groups.${this.groupKind}Mismatches`,
      groups.some((g) => g.misassigned.length),
    );
    return groups.map((g) => new GroupItem(project!, this.groupKind, g));
  }

  onActiveEditorChanged() {
    if (this.workspace.getActiveProject() !== this.project) this.refresh();
  }

  dispose() {
    clearTimeout(this.timer);
    this.view.dispose();
    this.changeEmitter.dispose();
  }

  static register(workspace: StitchWorkspace): vscode.Disposable[] {
    const trees = groupKinds.map((kind) => new GroupsTree(workspace, kind));
    workspace.groupsTrees = trees;
    const fix = async (kind: GroupKind) => {
      const project = workspace.getActiveProject();
      if (project) await applyAll(project, [kind]);
    };
    return [
      ...trees,
      vscode.window.onDidChangeActiveTextEditor(() => {
        for (const tree of trees) tree.onActiveEditorChanged();
      }),
      registerCommand('stitch.groups.fixTexture', () => fix('texture')),
      registerCommand('stitch.groups.fixAudio', () => fix('audio')),
      registerCommand('stitch.groups.reveal', (item?: GroupsTreeItem) => {
        if (!item || item instanceof GroupItem) return;
        const target =
          item instanceof GroupFolderItem ? item.folder : item.asset;
        if (workspace.tree?.reveal(target)) return;
        void vscode.window.showWarningMessage(
          `"${item.label}" isn't in the resource tree. It may not exist, or be hidden by a filter.`,
        );
      }),
      registerCommand(
        'stitch.groups.editAssignment',
        async (item?: GroupsTreeItem) => {
          if (!(item instanceof GroupFolderItem)) return;
          await openAssignment(item.project, item.groupKind, item.folder);
        },
      ),
      registerCommand(
        'stitch.groups.deleteAssignment',
        async (item?: GroupsTreeItem) => {
          if (!(item instanceof GroupFolderItem)) return;
          await removeAssignment(item.project, item.groupKind, item.folder);
        },
      ),
    ];
  }
}
