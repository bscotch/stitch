import type { Asset } from '@bscotch/gamemaker-project';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vscode from 'vscode';
import type { SpineMessage, SpriteMessage } from '../../shared/index.js';
import { getProject, getWorkspace, projectDir, waitFor } from './lib.mjs';

describe('sprite editor', () => {
  let editor: any;
  let sprite: Asset<'sprites'>;
  /** The number of times that a page has loaded */
  let loads = 0;
  /** Everything sent to the pages */
  const messages: any[] = [];

  before(async () => {
    const project = await getProject();
    sprite = project.gm.getAsset('sp_new', 'sprites')!;
    assert.ok(sprite);
    editor = (await getWorkspace()).spriteEditor;
    const { onMessage, showSprite } = editor;
    editor.onMessage = (message: any) => {
      if (message.kind === 'ready') loads++;
      return onMessage.call(editor, message);
    };
    editor.showSprite = () => {
      showSprite.call(editor);
      const { host } = editor;
      if (!host || host.spied) return;
      host.spied = true;
      const { post } = host;
      host.post = (message: any) => {
        messages.push(message);
        return post.call(host, message);
      };
    };
  });

  after(() => editor.panel?.dispose());

  const open = (asset: Asset) =>
    vscode.commands.executeCommand('stitch.assets.editSprite', asset);

  const edit = (id: number, xorigin: number, yorigin: number, zoom = 2) =>
    editor.onMessage({
      kind: 'edit',
      edit: id,
      name: sprite.name,
      xorigin,
      yorigin,
      zoom,
    });

  const originOnDisk = () => {
    const yy = fs.readFileSync(sprite.yyPath, 'utf8');
    return ['xorigin', 'yorigin'].map((field) =>
      Number(yy.match(new RegExp(`"${field}":(\\d+)`))?.[1]),
    );
  };

  it('shows a sprite', async () => {
    await open(sprite);
    const message: SpriteMessage = await waitFor(() => messages[0]);
    assert.equal(message.kind, 'sprite');
    assert.equal(message.sprite.name, 'sp_new');
    assert.equal(message.sprite.frameUrls.length, sprite.frameIds.length);
    for (const url of message.sprite.frameUrls) assert.match(url, /modified/);
    assert.equal(editor.panel.title, 'sp_new');
  });

  it('saves edits, without reloading the page', async () => {
    const loadsBefore = loads;
    edit(1, 3, 4);
    edit(2, 5, 6);
    const message: SpriteMessage = await waitFor(() =>
      messages.find((m) => m.savedEdit === 2),
    );
    assert.deepEqual(originOnDisk(), [5, 6]);
    assert.equal(message.sprite.xorigin, 5);
    assert.equal(message.sprite.zoom, 2);
    assert.ok(!messages.some((m) => m.savedEdit === 1));
    assert.equal(loads, loadsBefore);
  });

  it('shows changes to the sprite', async () => {
    const project = await getProject();
    messages.length = 0;
    await project.gm.updateYy(sprite, (yy) => {
      yy.sequence.xorigin = 7;
    });
    await waitFor(() => messages.some((m) => m.sprite.xorigin === 7));
  });

  it('shows Spine sprites, saving pending edits of the last sprite', async () => {
    const dir = path.join(projectDir, 'spine');
    const samples = path.resolve(
      vscode.extensions.getExtension('bscotch.bscotch-stitch-vscode')!
        .extensionPath,
      'webviews/src/views/spine-viewer/samples',
    );
    fs.cpSync(samples, dir, { recursive: true });
    const spineSprite = {
      name: 'sp_spine',
      isSpineSprite: true,
      spinePaths: {
        atlas: path.join(dir, 'skeleton.atlas'),
        json: path.join(dir, 'skeleton.json'),
      },
      yy: { width: 1, height: 2, sequence: { xorigin: 3, yorigin: 4 } },
    };
    messages.length = 0;
    edit(3, 8, 9);
    editor.revealPanel(spineSprite);
    const message: SpineMessage = await waitFor(() =>
      messages.find((m) => m.kind === 'spine'),
    );
    assert.equal(message.sprite.name, 'sp_spine');
    assert.deepEqual(Object.keys(message.sprite.dataUris).sort(), [
      'skeleton.atlas',
      'skeleton.json',
      'skeleton.png',
    ]);
    assert.ok(message.sprite.summary.animations.length);
    await waitFor(() => originOnDisk().join() === '8,9');
    assert.equal(spineSprite.yy.sequence.xorigin, 3);

    // Unreadable files
    editor.revealPanel({
      ...spineSprite,
      spinePaths: { atlas: 'nope', json: 'nope.json' },
    });
    await waitFor(() => messages.some((m) => m.kind === 'error'));
  });

  it('can go back to the sprite, and be closed and opened again', async () => {
    messages.length = 0;
    await open(sprite);
    const isSprite = (m: any) =>
      m.kind === 'sprite' && m.sprite.xorigin === 8 && m.sprite.zoom === 2;
    await waitFor(() => messages.some(isSprite));
    editor.panel.dispose();
    await waitFor(() => !editor.panel);
    messages.length = 0;
    await open(sprite);
    await waitFor(() => messages.some(isSprite));
  });
});
