/**
 * The Texture Groups and Audio Groups views. (These tests change the sample
 * project.)
 */
import type { Asset, GameMakerProject } from '@bscotch/gamemaker-project';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vscode from 'vscode';
import type { GroupsTree, GroupsTreeItem } from '../../src/groupsTree.mjs';
import type { StitchWorkspace } from '../../src/extension.workspace.mjs';
import {
  getProject,
  getWorkspace,
  openDocument,
  projectUri,
  revert,
  setText,
  waitFor,
} from './lib.mjs';

const configFile = projectUri('stitch.config.json').fsPath;
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

for (const kind of ['texture', 'audio'] as const) {
  const field = `${kind}GroupAssignments` as const;
  const idField = `${kind}GroupId` as const;

  describe(`${kind} groups view`, function () {
    let workspace: StitchWorkspace;
    let gm: GameMakerProject;
    let tree: GroupsTree;
    let originalConfig: string;
    let a: Asset;
    let b: Asset;
    let none: Asset;
    let errors: string[];
    let warnings: string[];
    /** The button to click on information messages */
    let click: string | undefined;
    const { showErrorMessage, showInformationMessage, showWarningMessage } =
      vscode.window;

    const run = async (command: string, ...args: unknown[]) =>
      await vscode.commands.executeCommand(`stitch.groups.${command}`, ...args);

    async function setConfig(assignments: Record<string, string>) {
      fs.writeFileSync(
        configFile,
        JSON.stringify({ [field]: assignments }, null, 2),
      );
      await gm.reconcile([configFile]);
    }

    async function setAutoAssign(enabled: boolean | undefined) {
      await vscode.workspace
        .getConfiguration('stitch')
        .update(
          'groups.autoAssign',
          enabled,
          vscode.ConfigurationTarget.Global,
        );
    }

    async function create(folder: string, name: string): Promise<Asset> {
      const source = path.join(path.dirname(gm.dir), `view_${kind}`);
      fs.writeFileSync(`${source}.png`, png);
      fs.writeFileSync(`${source}.ogg`, '');
      const assetPath = `${folder}/view_${kind}_${name}`;
      return kind === 'texture'
        ? await gm.createSprite(assetPath, `${source}.png`)
        : await gm.createSound(assetPath, `${source}.ogg`);
    }

    function find(
      label: string,
      within?: GroupsTreeItem,
    ): GroupsTreeItem | undefined {
      for (const item of tree.getChildren(within)) {
        if (item.label === label) return item;
        const found = find(label, item);
        if (found) return found;
      }
      return undefined;
    }

    function get(...labels: string[]): GroupsTreeItem {
      let item: GroupsTreeItem | undefined;
      for (const label of labels) {
        const next = tree.getChildren(item).find((i) => i.label === label);
        assert.ok(next, `${label} (of ${labels}) is in the tree`);
        item = next;
      }
      return item!;
    }

    const labels = (...within: string[]) =>
      tree.getChildren(get(...within)).map((i) => i.label);

    const groupOf = (asset: Asset) => (asset.yy as any)[idField].name;

    /** Wait until the view has been told to refresh because of a change */
    async function refreshes(change: () => unknown) {
      let count = 0;
      const listener = tree.onDidChangeTreeData(() => count++);
      try {
        await change();
        await waitFor(() => count, { label: 'the view to refresh' });
      } finally {
        listener.dispose();
      }
    }

    before(async function () {
      workspace = await getWorkspace();
      gm = (await getProject()).gm;
      tree = workspace.groupsTrees!.find((t) => t.groupKind === kind)!;
      originalConfig = fs.readFileSync(configFile, 'utf8');
      await setAutoAssign(false);
      await setConfig({});
      a = await create('ViewA', 'a');
      b = await create('ViewA/Sub', 'b');
      none = await create('ViewNone', 'none');
    });

    beforeEach(async function () {
      errors = [];
      warnings = [];
      click = undefined;
      const window = vscode.window as any;
      window.showInformationMessage = () => Promise.resolve(click);
      window.showErrorMessage = (message: string) => {
        errors.push(message);
        return Promise.resolve();
      };
      window.showWarningMessage = (message: string) => {
        warnings.push(message);
        return Promise.resolve();
      };
      await setAutoAssign(false);
      await setConfig({
        ViewA: `view_${kind}_group_a`,
        'viewa//sub': `view_${kind}_group_sub`,
        ViewMissing: `view_${kind}_group_missing`,
      });
      await gm.applyGroupAssignments();
    });

    afterEach(function () {
      Object.assign(vscode.window, {
        showErrorMessage,
        showInformationMessage,
        showWarningMessage,
      });
    });

    after(async function () {
      fs.writeFileSync(configFile, originalConfig);
      await gm.reconcile([configFile]);
      await setAutoAssign(undefined);
      workspace.spriteEditor?.panel?.dispose();
    });

    it('shows what is in each group', async function () {
      assert.deepEqual(labels(`view_${kind}_group_a`), ['ViewA']);
      assert.deepEqual(labels(`view_${kind}_group_a`, 'ViewA'), [a.name]);
      assert.deepEqual(labels(`view_${kind}_group_sub`, 'viewa/sub'), [b.name]);
      // Not created until it's needed, but it's assigned
      assert.deepEqual(labels(`view_${kind}_group_missing`), ['ViewMissing']);
      assert.deepEqual(labels(`view_${kind}_group_missing`, 'ViewMissing'), []);
      assert.match(
        `${get(`view_${kind}_group_missing`).description}`,
        /^0 .*not in the project$/,
      );
      assert.deepEqual(find(none.name)!.parent!.kind, 'group');

      // IDs must be unique
      const ids = new Set<string>();
      const visit = (item?: GroupsTreeItem) => {
        for (const child of tree.getChildren(item)) {
          assert.ok(!ids.has(child.id!), child.id);
          ids.add(child.id!);
          visit(child);
        }
      };
      visit();
    });

    it('is rendered by VSCode', async function () {
      await vscode.commands.executeCommand(
        `bscotch-stitch-${kind}-groups.focus`,
      );
      await waitFor(() => tree.view.visible);
      const item = get(`view_${kind}_group_a`, 'ViewA', a.name);
      // (Throws if it can't be found)
      await tree.view.reveal(item, { expand: true });
      assert.equal(tree.view.selection[0]?.label, a.name);
    });

    it('marks misassigned assets, and fixes them', async function () {
      await refreshes(() => setConfig({ ViewA: `view_${kind}_group_fixed` }));
      const group = get(`view_${kind}_group_a`);
      const item = get(`view_${kind}_group_a`, a.name);
      assert.equal(item.description, `should be in view_${kind}_group_fixed`);
      assert.match(`${group.description}`, /1 misassigned$/);
      assert.equal((item.iconPath as vscode.ThemeIcon).id, 'error');
      await refreshes(() =>
        run(kind === 'texture' ? 'fixTexture' : 'fixAudio'),
      );
      assert.deepEqual(labels(`view_${kind}_group_fixed`, 'ViewA'), [
        a.name,
        b.name,
      ]);
      assert.deepEqual(labels(`view_${kind}_group_a`), []);
      assert.deepEqual(errors, []);
    });

    it('enables the fix button only if needed', async function () {
      const contexts: unknown[] = [];
      const commands = vscode.commands as any;
      const { executeCommand } = commands;
      commands.executeCommand = (...args: unknown[]) => {
        if (args[0] === 'setContext') contexts.push(args.slice(1));
        return executeCommand.apply(commands, args);
      };
      try {
        const key = `stitch.groups.${kind}Mismatches`;
        contexts.length = 0;
        tree.getChildren();
        assert.deepEqual(contexts, [[key, false]]);
        await setConfig({ ViewA: `view_${kind}_group_other` });
        contexts.length = 0;
        tree.getChildren();
        assert.deepEqual(contexts, [[key, true]]);
      } finally {
        commands.executeCommand = executeCommand;
      }
    });

    it('follows moved and changed assets', async function () {
      await refreshes(() => gm.moveAsset(a, 'ViewNone'));
      assert.deepEqual(labels(`view_${kind}_group_a`), [a.name, 'ViewA']);
      await refreshes(() => gm.moveAsset(a, 'ViewA'));
      assert.deepEqual(labels(`view_${kind}_group_a`), ['ViewA']);
    });

    it('opens the assignment to edit it', async function () {
      const cases = [
        [get(`view_${kind}_group_a`, 'ViewA'), '"ViewA"'],
        [get(`view_${kind}_group_sub`, 'viewa/sub'), '"viewa//sub"'],
      ] as const;
      for (const [item, expected] of cases) {
        const document = await openDocument('stitch.config.json');
        await waitFor(() => document.getText().includes('"viewa//sub"'));
        await run('editAssignment', item);
        const editor = vscode.window.activeTextEditor!;
        assert.equal(editor.document.uri.fsPath, document.uri.fsPath);
        assert.equal(document.getText(editor.selection), expected);
      }
    });

    it('deletes assignments and reassigns', async function () {
      await setAutoAssign(true);
      await run('deleteAssignment', get(`view_${kind}_group_sub`, 'viewa/sub'));
      assert.deepEqual(Object.keys(gm.config[field]!), [
        'ViewA',
        'ViewMissing',
      ]);
      assert.equal(groupOf(b), `view_${kind}_group_a`);
      // Nothing applies after this, so it stays where it is
      await run('deleteAssignment', get(`view_${kind}_group_a`, 'ViewA'));
      assert.deepEqual(labels(`view_${kind}_group_a`), [a.name, b.name]);
      assert.deepEqual(errors, []);
    });

    it('offers to reassign after deleting, if auto-assign is disabled', async function () {
      await run('deleteAssignment', get(`view_${kind}_group_sub`, 'viewa/sub'));
      assert.equal(groupOf(b), `view_${kind}_group_sub`);
      assert.equal(
        get(`view_${kind}_group_sub`, b.name).description,
        `should be in view_${kind}_group_a`,
      );
      await setConfig({
        ViewA: `view_${kind}_group_a`,
        'ViewA/Sub': `view_${kind}_group_sub`,
      });
      click = 'Apply Now';
      await run('deleteAssignment', get(`view_${kind}_group_sub`, 'ViewA/Sub'));
      await waitFor(() => groupOf(b) === `view_${kind}_group_a`);
    });

    it('does not delete assignments if the config has unsaved changes', async function () {
      const document = await openDocument('stitch.config.json');
      const before = fs.readFileSync(configFile, 'utf8');
      await waitFor(() => document.getText() === before);
      await setText(document, `${before}\n`);
      try {
        await run('deleteAssignment', get(`view_${kind}_group_a`, 'ViewA'));
        assert.match(errors[0], /unsaved changes/);
        assert.equal(fs.readFileSync(configFile, 'utf8'), before);
      } finally {
        await revert(document);
      }
    });

    it('reveals assets and folders in the resource tree', async function () {
      const { view } = workspace.tree!;
      const selected = () => view.selection[0] as any;
      await run('reveal', get(`view_${kind}_group_a`, 'ViewA', a.name));
      await waitFor(() => selected()?.asset === a, { label: 'the asset' });
      // (Despite the different casing)
      await run('reveal', get(`view_${kind}_group_sub`, 'viewa/sub'));
      await waitFor(() => selected()?.path === 'ViewA/Sub', {
        label: 'the folder',
      });
      assert.deepEqual(warnings, []);
      await run('reveal', get(`view_${kind}_group_missing`, 'ViewMissing'));
      assert.match(warnings[0], /"ViewMissing" isn't in the resource tree/);
    });

    it('opens assets', async function () {
      const { command } = get(`view_${kind}_group_a`, 'ViewA', a.name);
      await vscode.commands.executeCommand(
        command!.command,
        ...command!.arguments!,
      );
      if (kind === 'texture') {
        await waitFor(() => workspace.spriteEditor!.editing === a);
      } else {
        await waitFor(() =>
          vscode.window.tabGroups.activeTabGroup.activeTab?.label.startsWith(
            a.name,
          ),
        );
      }
    });

    it('does nothing when run without an item', async function () {
      for (const command of ['reveal', 'editAssignment', 'deleteAssignment']) {
        await run(command);
        await run(command, get(`view_${kind}_group_a`));
      }
      assert.deepEqual([...errors, ...warnings], []);
    });
  });
}
