import type { Asset } from '@bscotch/gamemaker-project';
import { Yy } from '@bscotch/yy';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vscode from 'vscode';
import type {
  SpineMessage,
  SpriteActionMessage,
  SpriteMessage,
  SpriteProperties,
} from '../../shared/index.js';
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

  const edit = (id: number, changes: Partial<SpriteProperties>) =>
    editor.onMessage({ kind: 'edit', edit: id, name: sprite.name, changes });

  const zoom = (id: number, value: number | null, name = sprite.name) =>
    editor.onMessage({ kind: 'zoom', edit: id, name, zoom: value });

  const act = (kind: SpriteActionMessage['kind']) =>
    editor.onMessage({ kind, name: sprite.name });

  const yyOnDisk = () => Yy.readSync(sprite.yyPath, 'sprites');

  const waitForSprite = (
    matches: (message: SpriteMessage) => boolean | undefined,
  ): Promise<SpriteMessage> =>
    waitFor(() => messages.find((m) => m.kind === 'sprite' && matches(m)));

  const setSetting = (setting: string, value: unknown) =>
    vscode.workspace
      .getConfiguration('stitch')
      .update(setting, value, vscode.ConfigurationTarget.Global);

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
    zoom(0, 2);
    await waitForSprite((m) => m.savedZoom === 0);
    edit(1, { xorigin: 3, yorigin: 4 });
    edit(2, { xorigin: 5, yorigin: 6 });
    const message: SpriteMessage = await waitFor(() =>
      messages.find((m) => m.savedEdit === 2),
    );
    assert.deepEqual(originOnDisk(), [5, 6]);
    assert.equal(message.sprite.properties.xorigin, 5);
    assert.equal(yyOnDisk().origin, 9);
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
    await waitFor(() =>
      messages.some((m) => m.sprite.properties?.xorigin === 7),
    );
  });

  it('combines edits of different properties', async () => {
    const before = yyOnDisk();
    edit(10, { playbackSpeed: 12 });
    edit(11, { For3D: true, edgeFiltering: true });
    edit(12, { playbackSpeed: 13, playbackSpeedType: 1 });
    const { sprite: info } = await waitForSprite((m) => m.savedEdit === 12);
    const yy = yyOnDisk();
    assert.equal(yy.sequence.playbackSpeed, 13);
    assert.equal(yy.sequence.playbackSpeedType, 1);
    assert.equal(yy.For3D, true);
    assert.equal(yy.edgeFiltering, true);
    assert.equal(yy.HTile, before.HTile);
    assert.equal(info.properties.playbackSpeed, 13);
    edit(13, { For3D: false, edgeFiltering: false, playbackSpeedType: 0 });
    await waitForSprite((m) => m.savedEdit === 13);
  });

  it('saves collision masks', async () => {
    const maskOnDisk = () => {
      const { bbox_left, bbox_top, bbox_right, bbox_bottom } = yyOnDisk();
      return [bbox_left, bbox_top, bbox_right, bbox_bottom];
    };
    // (The sample's mask goes past its frame)
    assert.deepEqual(maskOnDisk(), [0, 0, 64, 64]);
    edit(20, { bbox: { left: 0, top: 0, right: 63, bottom: 63 } });
    await waitForSprite((m) => m.savedEdit === 20);
    assert.deepEqual(maskOnDisk(), [0, 0, 63, 63]);
    edit(21, {
      collisionKind: 2,
      bbox: { left: 1, top: 2, right: 3, bottom: 4 },
    });
    await waitForSprite((m) => m.savedEdit === 21);
    assert.deepEqual(maskOnDisk(), [1, 2, 3, 4]);
    assert.equal(yyOnDisk().collisionKind, 2);
    edit(22, { bboxMode: 1 });
    await waitForSprite((m) => m.savedEdit === 22);
    assert.deepEqual(maskOnDisk(), [0, 0, 63, 63]);
  });

  it('reports invalid edits, and undoes them in the view', async () => {
    const { showErrorMessage } = vscode.window;
    const errors: string[] = [];
    (vscode.window as any).showErrorMessage = (message: string) => {
      errors.push(message);
      return Promise.resolve(undefined);
    };
    try {
      edit(30, { textureGroup: 'Nope' });
      const { sprite: info } = await waitForSprite((m) => m.savedEdit === 30);
      assert.equal(info.properties.textureGroup, 'Default');
      assert.ok(errors.some((e) => e.includes('no texture group')));
    } finally {
      vscode.window.showErrorMessage = showErrorMessage;
    }
  });

  it('can create a texture group', async () => {
    const { showInputBox } = vscode.window;
    try {
      (vscode.window as any).showInputBox = () => Promise.resolve(undefined);
      await act('new-group');
      assert.equal(yyOnDisk().textureGroupId.name, 'Default');
      (vscode.window as any).showInputBox = () => Promise.resolve(' Sprites ');
      await act('new-group');
    } finally {
      vscode.window.showInputBox = showInputBox;
    }
    assert.deepEqual(yyOnDisk().textureGroupId, {
      name: 'Sprites',
      path: 'texturegroups/Sprites',
    });
    const { sprite: info } = await waitForSprite(
      (m) => m.sprite.properties.textureGroup === 'Sprites',
    );
    assert.ok(info.textureGroups.includes('Sprites'));
    edit(40, { textureGroup: 'Default' });
    await waitForSprite((m) => m.savedEdit === 40);
    assert.equal(yyOnDisk().textureGroupId.name, 'Default');
  });

  it('shows, opens, enforces and fixes assigned texture groups', async () => {
    const project = await getProject();
    const configFile = path.join(projectDir, 'stitch.config.json');
    const original = fs.existsSync(configFile)
      ? fs.readFileSync(configFile, 'utf8')
      : undefined;
    const { folder } = sprite;
    await setSetting('groups.autoAssign', false);
    try {
      messages.length = 0;
      fs.writeFileSync(
        configFile,
        JSON.stringify({ textureGroupAssignments: { [folder]: 'Sprites' } }),
      );
      await project.gm.reconcile([configFile]);
      const { sprite: info } = await waitForSprite(
        (m) => !!m.sprite.assignment,
      );
      assert.deepEqual(info.assignment, { folder, group: 'Sprites' });
      assert.equal(info.properties.textureGroup, 'Default');

      edit(50, { textureGroup: 'Default' }); // (Not a change)
      edit(51, { HTile: true });
      await waitForSprite((m) => m.savedEdit === 51);
      assert.equal(yyOnDisk().HTile, true);
      assert.equal(yyOnDisk().textureGroupId.name, 'Default');

      await act('fix-group');
      assert.equal(yyOnDisk().textureGroupId.name, 'Sprites');
      await waitForSprite(
        (m) => m.sprite.properties.textureGroup === 'Sprites',
      );

      edit(52, { textureGroup: 'Default' });
      await waitForSprite((m) => m.savedEdit === 52);
      assert.equal(yyOnDisk().textureGroupId.name, 'Sprites');

      await act('open-assignment');
      const textEditor = vscode.window.activeTextEditor!;
      assert.equal(
        path.normalize(textEditor.document.uri.fsPath),
        path.normalize(configFile),
      );
      assert.equal(
        textEditor.document.getText(textEditor.selection),
        JSON.stringify(folder),
      );
    } finally {
      await setSetting('groups.autoAssign', undefined);
      if (original === undefined) fs.rmSync(configFile);
      else fs.writeFileSync(configFile, original);
      await project.gm.reconcile([configFile]);
      await open(sprite);
    }
  });

  it('can be revealed in the resource tree', async () => {
    const { tree } = await getWorkspace();
    await act('reveal');
    await waitFor(() => (tree as any).view.selection[0]?.asset === sprite);
  });

  it('can share the zoom between sprites', async () => {
    const other = {
      ...sprite,
      name: 'sp_other',
      isSpineSprite: false,
      yy: { ...sprite.yy, width: 1024 },
      framePaths: [],
    };
    const show = async (shown: any) => {
      messages.length = 0;
      editor.revealPanel(shown);
      return (await waitForSprite((m) => m.sprite.name === shown.name)).sprite;
    };
    try {
      // By default, each has its own
      let info = await show(other);
      assert.equal(info.zoom, null);
      assert.deepEqual(info.initialWidths, { min: 128, max: 512 });
      assert.equal((await show(sprite)).zoom, 2);

      messages.length = 0;
      await setSetting('sprites.editor.zoomScope', 'shared');
      await waitForSprite((m) => m.sprite.zoom === null);
      zoom(60, 3);
      await waitForSprite((m) => m.savedZoom === 60);
      assert.equal((await show(other)).zoom, 3);
      zoom(61, null, 'sp_other');
      await waitForSprite((m) => m.savedZoom === 61);
      assert.equal((await show(sprite)).zoom, null);

      messages.length = 0;
      await setSetting('sprites.editor.minInitialWidth', 0);
      info = (await waitForSprite((m) => m.sprite.initialWidths.min === 0))
        .sprite;
      assert.equal(info.zoom, null);
    } finally {
      await setSetting('sprites.editor.minInitialWidth', undefined);
      await setSetting('sprites.editor.zoomScope', undefined);
      await show(sprite);
    }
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
    edit(3, { xorigin: 8, yorigin: 9 });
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
      m.kind === 'sprite' &&
      m.sprite.properties.xorigin === 8 &&
      m.sprite.zoom === 2;
    await waitFor(() => messages.some(isSprite));
    editor.panel.dispose();
    await waitFor(() => !editor.panel);
    messages.length = 0;
    await open(sprite);
    await waitFor(() => messages.some(isSprite));
  });
});
