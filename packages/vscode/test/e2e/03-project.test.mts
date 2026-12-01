/**
 * Changing the project (these tests change the sample project, so they run
 * last).
 */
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
