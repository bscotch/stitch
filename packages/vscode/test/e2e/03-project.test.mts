/**
 * Changing the project (these tests change the sample project, so they run
 * last).
 */
import { planDeletion, type AssetDependency } from '@bscotch/gamemaker-project';
import { codeDependenciesRequest } from '@bscotch/gml-language-server/protocol';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vscode from 'vscode';
import type { Treeable } from '../../src/tree.items.mjs';
import {
  getProject,
  getWorkspace,
  projectUri,
  treeAsset,
  treeItems,
  waitFor,
  workspaceSymbolNames,
} from './lib.mjs';

describe('Asset tree and project changes', function () {
  it('lists every asset in the tree', async function () {
    const workspace = await getWorkspace();
    const project = await getProject();
    const assets = treeItems(workspace).filter((i) => i.kind === 'asset');
    assert.equal(assets.length, project.gm.assetCount);
  });

  it('follows new assets, in the tree and the language server', async function () {
    const workspace = await getWorkspace();
    const project = await getProject();
    await project.gm.createScript(
      'Tests/scr_e2e',
      'function e2e_new_function() {}\n',
    );
    await waitFor(() => treeAsset(workspace, 'scr_e2e'), {
      label: 'the new script in the tree',
    });
    await waitFor(async () =>
      (await workspaceSymbolNames('e2e_new_function')).includes(
        'e2e_new_function',
      ),
    );
  });

  it('labels collision events with their object (#236, #280)', async function () {
    const workspace = await getWorkspace();
    const project = await getProject();
    const object = project.gm.requireAsset('o_child1', 'objects');
    await project.gm.createObjectEvent(object, 'Collision_o_object');
    const item = await waitFor(() => treeAsset(workspace, 'o_child1'));
    const labels = await waitFor(() => {
      const l = workspace.tree!.getChildren(item)!.map((c) => c.label);
      return l.includes('Collision (o_object)') && l;
    });
    assert.ok(labels.includes('Create'));
  });

  it('renames assets, updating code that refers to them', async function () {
    const workspace = await getWorkspace();
    const project = await getProject();
    const renamed = await workspace.renameAsset(
      project.gm.requireAsset('o_parent'),
      'o_parent_renamed',
    );
    assert.equal(project.gm.getAsset('o_parent_renamed'), renamed);
    const script1 = projectUri('scripts', 'Script1', 'Script1.gml');
    assert.match(
      fs.readFileSync(script1.fsPath, 'utf8'),
      /with o_parent_renamed/,
    );
    await waitFor(() => treeAsset(workspace, 'o_parent_renamed'));
    // The language server follows
    const document = await vscode.workspace.openTextDocument(script1);
    const offset = document.getText().indexOf('o_parent_renamed') + 1;
    await waitFor(async () => {
      const info = await workspace.getSymbolInfo(
        document,
        document.positionAt(offset),
      );
      return info?.kind === 'asset';
    });
  });

  it('renames what is selected in the tree when run by keybinding (#237)', async function () {
    const workspace = await getWorkspace();
    const project = await getProject();
    const { view } = workspace.tree!;
    await vscode.commands.executeCommand('bscotch-stitch-resources.focus');
    await waitFor(() => view.visible, { label: 'the asset tree' });
    // (Looked up on each try, since the tree is rebuilt when the project changes)
    const select = (find: () => Treeable | undefined) =>
      waitFor(
        async () => {
          const item = find();
          if (!item) return false;
          await view.reveal(item, { select: true, focus: true });
          // (VSCode reports the new selection after a moment)
          await new Promise((r) => setTimeout(r, 250));
          return view.selection.length === 1 && view.selection[0] === item;
        },
        { label: 'the selection' },
      );
    const find = (test: (item: Treeable) => boolean) =>
      treeItems(workspace).find(test);
    await project.gm.createScript('Tests/scr_e2e_f2', '');

    const showInputBox = vscode.window.showInputBox;
    const prompts: (string | undefined)[] = [];
    let response: string | undefined;
    vscode.window.showInputBox = async (options?: vscode.InputBoxOptions) => {
      prompts.push(options?.prompt);
      return response;
    };
    // Keybindings don't provide any arguments
    const rename = () => vscode.commands.executeCommand('stitch.assets.rename');
    try {
      await select(() => find((i) => i.kind === 'tree-filter-group'));
      await rename();
      assert.deepEqual(prompts, [], 'Filters cannot be renamed');

      await select(() =>
        find((i) => i.kind === 'folder' && i.name === 'Tests'),
      );
      await rename();
      assert.deepEqual(prompts, ['Provide a new name for this folder']);

      await select(() => treeAsset(workspace, 'scr_e2e_f2'));
      response = 'scr_e2e_f2_renamed';
      await rename();
      assert.equal(prompts[1], 'Provide a new name for "scr_e2e_f2"');
    } finally {
      vscode.window.showInputBox = showInputBox;
    }
    assert.ok(project.gm.getAsset('scr_e2e_f2_renamed'));
    assert.ok(!project.gm.getAsset('scr_e2e_f2'));
  });

  it('does not use menu-only context in keybindings (#237)', function () {
    const { packageJSON } = vscode.extensions.getExtension(
      'bscotch.bscotch-stitch-vscode',
    )!;
    for (const { command, when } of packageJSON.contributes.keybindings) {
      // VSCode only sets `viewItem` for menus
      assert.doesNotMatch(when, /\bviewItem\b/, command);
    }
  });

  it('deletes assets', async function () {
    const workspace = await getWorkspace();
    const project = await getProject();
    await workspace.deleteAsset(project.gm.requireAsset('scr_e2e'));
    await waitFor(() => !treeAsset(workspace, 'scr_e2e'));
  });

  describe('batch deletion (#124)', function () {
    const showWarningMessage = vscode.window.showWarningMessage;
    let prompts: { message: string; detail: string; buttons: string[] }[];
    /** The button to choose */
    let response: string | undefined;

    beforeEach(function () {
      prompts = [];
      response = undefined;
      vscode.window.showWarningMessage = (async (
        message: string,
        options: vscode.MessageOptions,
        ...buttons: string[]
      ) => {
        prompts.push({ message, detail: options?.detail ?? '', buttons });
        return response;
      }) as typeof showWarningMessage;
    });
    afterEach(function () {
      vscode.window.showWarningMessage = showWarningMessage;
    });

    const run = (...args: unknown[]) =>
      vscode.commands.executeCommand('stitch.assets.delete', ...args);

    /** Find an item of the tree, once it's there */
    async function item(name: string, kind = 'asset') {
      const workspace = await getWorkspace();
      return await waitFor(
        () =>
          treeItems(workspace).find(
            (i) =>
              i.kind === kind &&
              (i.kind === 'asset'
                ? i.asset.name === name
                : i.kind === 'folder' && i.path === name),
          ),
        { label: name },
      );
    }

    /** Create assets, and a script outside of `Del` that uses `scr_used` */
    async function setUp() {
      const { gm, client } = await getProject();
      await gm.createScript('Del/A/scr_used', 'function e2e_used() {}\n');
      await gm.createScript('Del/B/scr_unused', 'function e2e_unused() {}\n');
      await gm.createScript(
        'scr_user',
        'function e2e_user() { e2e_used(); }\n',
      );
      await gm.createFolder('Del/Empty');
      // (The language server follows changes after a moment)
      await waitFor(
        async () =>
          (
            await client!.sendRequest<AssetDependency[]>(
              codeDependenciesRequest,
            )
          ).some((d) => d.requirement.name === 'scr_used'),
        { label: 'the dependency' },
      );
      await item('scr_user');
      return gm;
    }

    async function tearDown() {
      const { gm } = await getProject();
      const { all } = planDeletion(gm, {
        folders: ['Del'],
        assets: gm.listAssets('scripts').filter((a) => a.name === 'scr_user'),
      });
      await gm.deleteAssets(all.assets, all);
      const workspace = await getWorkspace();
      await waitFor(() => !treeAsset(workspace, 'scr_user'));
      await waitFor(
        () =>
          !treeItems(workspace).some(
            (i) => i.kind === 'folder' && i.path === 'Del',
          ),
      );
    }

    it('deletes one unreferenced thing without asking', async function () {
      const gm = await setUp();
      await run(await item('scr_unused'));
      assert.ok(!gm.getAsset('scr_unused'));
      await run(await item('Del/Empty', 'folder'));
      assert.ok(!gm.folders.includes('Del/Empty'));
      assert.equal(prompts.length, 0);
      await tearDown();
    });

    it('asks before deleting things used by code', async function () {
      const gm = await setUp();
      const used = await item('scr_used');
      await run(used);
      assert.equal(prompts.length, 1);
      assert.match(prompts[0].detail, /scr_used ← scr_user/);
      // (There would be nothing left to delete)
      assert.deepEqual(prompts[0].buttons, ['Delete Anyway']);
      assert.ok(gm.getAsset('scr_used'), 'Cancelled');

      response = 'Delete Anyway';
      await run(used);
      assert.ok(!gm.getAsset('scr_used'));
      assert.ok(gm.getAsset('scr_user'));
      await tearDown();
    });

    it('can keep what is referenced', async function () {
      const gm = await setUp();
      const folder = await item('Del', 'folder');
      await run(folder);
      assert.equal(prompts[0].message, 'Delete 1 folder and 2 assets?');
      assert.deepEqual(prompts[0].buttons, [
        'Delete Anyway',
        'Only Delete Non-Referenced Assets',
      ]);
      response = 'Only Delete Non-Referenced Assets';
      await run(folder);
      assert.ok(gm.getAsset('scr_used'));
      assert.ok(!gm.getAsset('scr_unused'));
      assert.deepEqual(gm.folders.filter((f) => f.startsWith('Del')).sort(), [
        'Del',
        'Del/A',
      ]);
      await tearDown();
    });

    it('deletes the selection if it includes the clicked item', async function () {
      const gm = await setUp();
      const [used, unused, user] = [
        await item('scr_used'),
        await item('scr_unused'),
        await item('scr_user'),
      ];
      // (Not in the selection)
      await run(unused, [used, user]);
      assert.equal(prompts.length, 0);
      assert.ok(!gm.getAsset('scr_unused'));
      assert.ok(gm.getAsset('scr_used') && gm.getAsset('scr_user'));

      // (They don't count as references to each other)
      response = 'Delete';
      await run(used, [used, user, await item('Del/Empty', 'folder')]);
      assert.equal(prompts[0].message, 'Delete 1 folder and 2 assets?');
      assert.deepEqual(prompts[0].buttons, ['Delete']);
      assert.ok(!gm.getAsset('scr_used') && !gm.getAsset('scr_user'));
      assert.ok(!gm.folders.includes('Del/Empty'));
      await tearDown();
    });

    it('always asks when run by keybinding', async function () {
      const workspace = await getWorkspace();
      const gm = await setUp();
      const { view } = workspace.tree!;
      await vscode.commands.executeCommand('bscotch-stitch-resources.focus');
      await waitFor(
        async () => {
          const unused = treeAsset(workspace, 'scr_unused');
          if (!unused) return false;
          await view.reveal(unused, { select: true, focus: true });
          await new Promise((r) => setTimeout(r, 250));
          return view.selection.length === 1 && view.selection[0] === unused;
        },
        { label: 'the selection' },
      );
      await run();
      assert.equal(prompts[0].message, 'Delete 1 asset?');
      assert.ok(gm.getAsset('scr_unused'), 'Cancelled');
      response = 'Delete';
      await run();
      assert.ok(!gm.getAsset('scr_unused'));
      await tearDown();
    });

    it('deletes things in assets', async function () {
      const workspace = await getWorkspace();
      const { gm } = await getProject();
      const object = await gm.createObject('Del/o_del');
      await gm.createObjectEvent(object, 'Step');
      await gm.createObjectEvent(object, 'Draw');
      const script = await gm.createScript('Del/scr_del');
      const treeObject = await item('o_del');
      const events = workspace
        .tree!.getChildren(treeObject)!
        .filter((e) => /Step|Draw/.test(`${e.label}`));
      assert.equal(events.length, 2);
      response = 'Delete';
      await run(events[0], [...events, await item('scr_del')]);
      assert.equal(prompts[0].message, 'Delete 1 asset and 2 events?');
      assert.ok(!gm.getAsset(script.name));
      assert.deepEqual(
        object.listEvents().map((e) => e.event.name),
        ['Create_0'],
      );

      // Sprite frames and room instances
      const image = gm.listAssets('sprites').find((i) => i.framePaths.length)!
        .framePaths[0];
      const sprite = await gm.createSprite('Del/sp_del', image);
      await gm.addSpriteFrames(sprite, [image, image]);
      const room = await gm.createRoom('Del/rm_del');
      const kept = await gm.addRoomInstance(room, object);
      await gm.addRoomInstance(room, object);
      const children = async (name: string) =>
        workspace.tree!.getChildren(await item(name))!;
      const frames = await children('sp_del');
      const instances = await children('rm_del');
      assert.equal(frames.length, 3);
      assert.equal(instances.length, 2);
      await run(frames[0], [frames[0], frames[2], instances[1]]);
      assert.equal(
        prompts[1].message,
        'Delete 2 sprite frames and 1 room instance?',
      );
      assert.equal(sprite.framePaths.length, 1);
      assert.deepEqual(
        room.roomInstances.map((i) => i.instanceId),
        [kept],
      );
      // (Covered by the sprite)
      const [frame] = await children('sp_del');
      await run(frame, [frame, await item('sp_del')]);
      assert.equal(prompts.length, 2);
      assert.ok(!gm.getAsset('sp_del'));
      await tearDown();
    });

    it('says when the filter hides what would be deleted', async function () {
      const workspace = await getWorkspace();
      await setUp();
      const tree = workspace.tree!;
      const { filterGroup } = tree.tree.folders[0];
      const filter = filterGroup.addFilter('scr_unused');
      tree.rebuild();
      await run(await item('Del', 'folder'));
      assert.equal(prompts[0].message, 'Delete 1 folder and 2 assets?');
      assert.match(prompts[0].detail, /1 asset hidden by the filter/);
      // Filters can be deleted, too
      await run(filter);
      assert.equal(filterGroup.filters.length, 0);
      assert.equal(prompts.length, 1);
      await tearDown();
    });

    it('does not delete projects or the filter group', async function () {
      const workspace = await getWorkspace();
      const { gm } = await getProject();
      const before = gm.assetCount;
      const project = workspace.tree!.tree.folders[0];
      response = 'Delete';
      await run(project, [project, project.filterGroup]);
      await run(project.filterGroup);
      await run(workspace.tree!.tree);
      assert.equal(prompts.length, 0);
      assert.equal(gm.assetCount, before);
    });
  });

  it('follows changes made outside VS Code (e.g. by git)', async function () {
    const file = projectUri('scripts', 'Reactions', 'Reactions.gml');
    fs.writeFileSync(file.fsPath, 'function e2e_external_function() {}\n');
    await waitFor(async () =>
      (await workspaceSymbolNames('e2e_external_function')).includes(
        'e2e_external_function',
      ),
    );
  });

  it('applies diagnostic settings (#202)', async function () {
    const config = vscode.workspace.getConfiguration('stitch');
    const file = projectUri('scripts', 'Reactions', 'Reactions.gml');
    await config.update(
      'diagnostics.missingDocs',
      'warning',
      vscode.ConfigurationTarget.Global,
    );
    try {
      await waitFor(() =>
        vscode.languages
          .getDiagnostics(file)
          .some((d) => d.code === 'missing-docs'),
      );
    } finally {
      await config.update(
        'diagnostics.missingDocs',
        undefined,
        vscode.ConfigurationTarget.Global,
      );
    }
  });
});
