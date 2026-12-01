/**
 * Deleting the sources of sprites that are deleted or renamed. (These tests
 * change the sample project.)
 */
import type { GameMakerProject } from '@bscotch/gamemaker-project';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vscode from 'vscode';
import type { StitchWorkspace } from '../../src/extension.workspace.mjs';
import { getProject, getWorkspace, treeAsset, waitFor } from './lib.mjs';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('sources of deleted and renamed sprites', function () {
  const { showWarningMessage, showInputBox } = vscode.window;
  const workspaceFs = Object.getOwnPropertyDescriptor(vscode.workspace, 'fs')!;
  const realFs = vscode.workspace.fs;
  let workspace: StitchWorkspace;
  let gm: GameMakerProject;
  let root: string;
  let importsConfig: string;
  let originalImports: string | undefined;
  let prompts: { message: string; detail: string; buttons: string[] }[];
  /** The button to choose in each dialog, by a part of its message */
  let responses: Record<string, string>;
  let newName: string;
  let trashed: string[];
  let canTrash: boolean;

  before(async function () {
    workspace = await getWorkspace();
    gm = (await getProject()).gm;
    root = path.join(path.dirname(gm.dir), 'e2e-deleted-sources');
    importsConfig = path.join(gm.dir, 'sprites/.stitch/sprites.import.json');
    originalImports = fs.existsSync(importsConfig)
      ? fs.readFileSync(importsConfig, 'utf8')
      : undefined;
    fs.mkdirSync(path.dirname(importsConfig), { recursive: true });
    // (The importer can't handle Git LFS pointers)
    for (const sprite of gm.listAssets('sprites')) {
      for (const file of fs.readdirSync(sprite.dir)) {
        const image = path.join(sprite.dir, file);
        if (!file.endsWith('.png')) continue;
        if (fs.readFileSync(image, 'latin1').startsWith('version https://')) {
          fs.writeFileSync(image, png);
        }
      }
    }
  });

  beforeEach(function () {
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(
      importsConfig,
      JSON.stringify({ sources: [{ source: '../e2e-deleted-sources' }] }),
    );
    prompts = [];
    responses = {};
    trashed = [];
    canTrash = true;
    const window = vscode.window as any;
    window.showWarningMessage = async (message: string, ...rest: any[]) => {
      const options = typeof rest[0] === 'object' ? rest.shift() : {};
      prompts.push({ message, detail: options.detail ?? '', buttons: rest });
      const key = Object.keys(responses).find((k) => message.includes(k));
      return key && responses[key];
    };
    window.showInputBox = async () => newName;
    const stub = {
      delete: async (
        uri: vscode.Uri,
        options?: { recursive?: boolean; useTrash?: boolean },
      ) => {
        assert.ok(options?.useTrash, 'Uses the trash');
        if (!canTrash) throw new Error('There is no trash');
        trashed.push(uri.fsPath);
        fs.rmSync(uri.fsPath, { recursive: !!options.recursive });
      },
    };
    Object.defineProperty(vscode.workspace, 'fs', {
      configurable: true,
      // (VSCode's is frozen)
      get: () => ({ ...realFs, ...stub }),
    });
  });

  afterEach(async function () {
    Object.assign(vscode.window, { showWarningMessage, showInputBox });
    Object.defineProperty(vscode.workspace, 'fs', workspaceFs);
    fs.rmSync(root, { recursive: true, force: true });
    const sprites = gm
      .listAssets('sprites')
      .filter((a) => a.name.startsWith('sp_src_'));
    await gm.deleteAssets(sprites);
    if (originalImports === undefined) fs.rmSync(importsConfig);
    else fs.writeFileSync(importsConfig, originalImports);
  });

  const sourceOf = (name: string) => path.join(root, 'exports', name);
  const importSprites = async () =>
    await vscode.commands.executeCommand('stitch.spriteSource.import');
  const deletePrompts = () =>
    prompts.filter((p) => p.message.startsWith('Also delete'));

  /** Add a source, and import it */
  async function importSprite(name: string) {
    fs.mkdirSync(sourceOf(name), { recursive: true });
    fs.writeFileSync(path.join(sourceOf(name), '0.png'), png);
    await importSprites();
    return await item(name);
  }
  const item = (name: string) =>
    waitFor(
      () => {
        // (Not the item of a deleted asset with the same name)
        const found = treeAsset(workspace, name);
        return (
          found?.kind === 'asset' && found.asset === gm.getAsset(name) && found
        );
      },
      { label: name },
    );
  const remove = (...args: unknown[]) =>
    vscode.commands.executeCommand('stitch.assets.delete', ...args);
  async function rename(treeItem: unknown, to: string) {
    newName = to;
    await vscode.commands.executeCommand('stitch.assets.rename', treeItem);
  }

  it('does not ask about sprites without sources', async function () {
    const sprite = await importSprite('sp_src_none');
    fs.rmSync(sourceOf('sp_src_none'), { recursive: true });
    await rename(sprite, 'sp_src_none2');
    await remove(await item('sp_src_none2'));
    assert.ok(!gm.getAsset('sp_src_none2'));
    assert.deepEqual(prompts, []);
  });

  it('deletes sources with sprites, so they are not imported again', async function () {
    const sprite = await importSprite('sp_src_a');
    await importSprite('sp_src_b');
    const psd = path.join(sourceOf('sp_src_b'), 'b.psd');
    fs.writeFileSync(psd, '');
    responses = { 'Also delete': 'Delete Sources', 'Delete 2': 'Delete' };
    await remove(sprite, [sprite, await item('sp_src_b')]);
    assert.equal(deletePrompts().length, 1);
    const [{ detail, buttons }] = deletePrompts();
    assert.ok(detail.includes(sourceOf('sp_src_a')), detail);
    assert.ok(detail.includes(sourceOf('sp_src_b')), detail);
    assert.deepEqual(buttons, ['Keep Sources', 'Delete Sources']);
    assert.deepEqual(trashed.sort(), [
      sourceOf('sp_src_a'),
      path.join(sourceOf('sp_src_b'), '0.png'),
    ]);
    assert.ok(fs.existsSync(psd));
    await importSprites();
    assert.ok(!gm.getAsset('sp_src_a') && !gm.getAsset('sp_src_b'));
  });

  it('can keep the sources', async function () {
    const sprite = await importSprite('sp_src_a');
    responses = { 'Also delete': 'Keep Sources' };
    await remove(sprite);
    assert.ok(!gm.getAsset('sp_src_a'));
    assert.ok(fs.existsSync(sourceOf('sp_src_a')));
    await importSprites();
    await rename(await item('sp_src_a'), 'sp_src_b');
    assert.ok(gm.getAsset('sp_src_b'));
    assert.ok(fs.existsSync(sourceOf('sp_src_a')));
    assert.deepEqual(trashed, []);
  });

  it('changes nothing if cancelled', async function () {
    const sprite = await importSprite('sp_src_a');
    await remove(sprite);
    await rename(sprite, 'sp_src_b');
    assert.equal(deletePrompts().length, 2);
    assert.ok(gm.getAsset('sp_src_a') && !gm.getAsset('sp_src_b'));
    assert.ok(fs.existsSync(sourceOf('sp_src_a')));
  });

  it('deletes the sources of renamed sprites', async function () {
    const sprite = await importSprite('sp_src_a');
    responses = { 'Also delete': 'Delete Sources' };
    await rename(sprite, 'sp_src_b');
    assert.ok(gm.getAsset('sp_src_b'));
    assert.deepEqual(trashed, [sourceOf('sp_src_a')]);
    await importSprites();
    assert.ok(!gm.getAsset('sp_src_a'));
  });

  it('does not ask when only the case changes', async function () {
    const sprite = await importSprite('sp_src_a');
    await rename(sprite, 'sp_src_A');
    assert.deepEqual(prompts, []);
    assert.equal(gm.requireAsset('sp_src_a').name, 'sp_src_A');
    assert.ok(fs.existsSync(sourceOf('sp_src_a')));
  });

  it('only deletes the sources of sprites that are deleted', async function () {
    const used = await importSprite('sp_src_used');
    const unused = await importSprite('sp_src_unused');
    const object = await gm.createObject('o_src_user');
    await gm.setObjectSprite(object, gm.requireAsset('sp_src_used', 'sprites'));
    responses = {
      'Also delete': 'Delete Sources',
      'Delete 2': 'Only Delete Non-Referenced Assets',
    };
    await remove(used, [used, unused]);
    assert.deepEqual(trashed, [sourceOf('sp_src_unused')]);
    assert.ok(gm.getAsset('sp_src_used') && !gm.getAsset('sp_src_unused'));
    await gm.deleteAsset(object);
  });

  it('asks before deleting permanently if there is no trash', async function () {
    canTrash = false;
    responses = { 'Also delete': 'Delete Sources' };
    await remove(await importSprite('sp_src_a'));
    await waitFor(() => prompts.some((p) => p.message.includes('the trash')));
    assert.deepEqual(prompts.at(-1)!.buttons, ['Delete Permanently']);
    assert.ok(fs.existsSync(sourceOf('sp_src_a')));

    await importSprites();
    responses['the trash'] = 'Delete Permanently';
    await remove(await item('sp_src_a'));
    await waitFor(() => !fs.existsSync(sourceOf('sp_src_a')));
  });

  it('keeps the sources if the project could not be changed', async function () {
    const sprite = await importSprite('sp_src_a');
    await importSprite('sp_src_taken');
    responses = { 'Also delete': 'Delete Sources' };
    const { showErrorMessage } = vscode.window;
    let errors = 0;
    (vscode.window as any).showErrorMessage = async () => void errors++;
    try {
      await rename(sprite, 'sp_src_taken');
    } finally {
      Object.assign(vscode.window, { showErrorMessage });
    }
    assert.ok(errors, 'The error is shown');
    assert.ok(gm.getAsset('sp_src_a'));
    assert.deepEqual(trashed, []);
  });
});
