import type { Asset } from '@bscotch/gamemaker-project';
import { Yy } from '@bscotch/yy';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vscode from 'vscode';
import type {
  SoundActionMessage,
  SoundMessage,
  SoundProperties,
} from '../../shared/index.js';
import {
  getProject,
  getWorkspace,
  projectDir,
  treeAsset,
  waitFor,
} from './lib.mjs';

/** A WAV file with a few silent samples */
function createWav(): Buffer {
  const samples = 100;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // Mono
  wav.writeUInt32LE(44100, 24);
  wav.writeUInt32LE(44100 * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  return wav;
}

describe('sound editor', () => {
  let editor: any;
  let sound: Asset<'sounds'>;
  /** The number of times that the page has loaded */
  let loads = 0;
  /** Everything sent to the page */
  const messages: SoundMessage[] = [];

  before(async () => {
    const project = await getProject();
    const source = path.join(path.dirname(projectDir), 'sfx_e2e_editor.wav');
    fs.writeFileSync(source, createWav());
    sound = await project.gm.createSound('Sounds/sfx_e2e_editor', source);
    const workspace = await getWorkspace();
    editor = workspace.soundEditor;
    const { onMessage, createPanel } = editor;
    editor.onMessage = (message: any) => {
      if (message.kind === 'ready') loads++;
      return onMessage.call(editor, message);
    };
    editor.createPanel = () => {
      const panel = createPanel.call(editor);
      const { host } = editor;
      const { post } = host;
      host.post = (message: any) => {
        messages.push(message);
        return post.call(host, message);
      };
      return panel;
    };
  });

  after(() => editor.panel?.dispose());

  const open = (asset: Asset) =>
    vscode.commands.executeCommand('stitch.assets.editSound', asset);

  const edit = (id: number, changes: Partial<SoundProperties>) =>
    editor.onMessage({ kind: 'edit', edit: id, name: sound.name, changes });

  const act = (kind: SoundActionMessage['kind']) =>
    editor.onMessage({ kind, name: sound.name });

  const yyOnDisk = () => Yy.readSync(sound.yyPath, 'sounds') as any;

  const waitForSound = (
    matches: (message: SoundMessage) => boolean | undefined,
  ): Promise<SoundMessage> => waitFor(() => messages.find(matches));

  it('shows a sound', async () => {
    await open(sound);
    const message = await waitForSound(() => true);
    assert.equal(message.sound.name, 'sfx_e2e_editor');
    assert.equal(message.sound.file?.name, 'sfx_e2e_editor.wav');
    assert.equal(message.sound.file?.size, createWav().length);
    assert.match(message.sound.file!.url, /modified/);
    // (The sample project is from before GameMaker 2024.1400)
    assert.deepEqual(message.sound.unsupported.sort(), [
      'compressionQuality',
      'exportDir',
    ]);
    // (Per the sample's Stitch config, `sfx_` sounds start out mono)
    assert.equal(message.sound.properties.channelFormat, 0);
    assert.ok(message.sound.audioGroups.includes('audiogroup_default'));
    assert.equal(editor.panel.title, 'sfx_e2e_editor');
    await waitFor(() => loads === 1);
  });

  it('is what tree items open, and the current asset while shown', async () => {
    const workspace = await getWorkspace();
    const item = await waitFor(() => treeAsset(workspace, sound.name));
    assert.equal(item.command?.command, 'stitch.assets.editSound');
    await waitFor(() => workspace.getCurrentAsset() === sound);
  });

  it('saves combined edits, without reloading the page', async () => {
    const loadsBefore = loads;
    edit(1, { volume: 0.5 });
    edit(2, { compression: 3, channelFormat: 1 });
    edit(3, { volume: 0.25, sampleRate: 22050 });
    const { sound: info } = await waitForSound((m) => m.savedEdit === 3);
    const yy = yyOnDisk();
    assert.equal(yy.volume, 0.25);
    assert.equal(yy.compression, 3);
    assert.equal(yy.type, 1);
    assert.equal(yy.sampleRate, 22050);
    assert.equal(info.properties.volume, 0.25);
    assert.equal(info.properties.channelFormat, 1);
    assert.ok(!messages.some((m) => m.savedEdit === 1 || m.savedEdit === 2));
    assert.equal(loads, loadsBefore);
  });

  it('shows changes to the sound', async () => {
    const project = await getProject();
    messages.length = 0;
    await project.gm.updateYy(sound, (yy) => {
      yy.volume = 0.75;
    });
    await waitForSound((m) => m.sound.properties.volume === 0.75);
  });

  it('reports invalid edits, and undoes them in the view', async () => {
    const { showErrorMessage } = vscode.window;
    const errors: string[] = [];
    (vscode.window as any).showErrorMessage = (message: string) => {
      errors.push(message);
      return Promise.resolve(undefined);
    };
    try {
      edit(10, { audioGroup: 'Nope' });
      let { sound: info } = await waitForSound((m) => m.savedEdit === 10);
      assert.equal(info.properties.audioGroup, 'audiogroup_default');
      assert.ok(errors.some((e) => e.includes('no audio group')));

      edit(11, { compressionQuality: 8 });
      ({ sound: info } = await waitForSound((m) => m.savedEdit === 11));
      assert.equal(yyOnDisk().compressionQuality, undefined);
      assert.ok(errors.some((e) => e.includes('2024.1400')));
    } finally {
      vscode.window.showErrorMessage = showErrorMessage;
    }
  });

  it('can create an audio group', async () => {
    const { showInputBox } = vscode.window;
    try {
      (vscode.window as any).showInputBox = () => Promise.resolve(' Effects ');
      await act('new-group');
    } finally {
      vscode.window.showInputBox = showInputBox;
    }
    assert.deepEqual(yyOnDisk().audioGroupId, {
      name: 'Effects',
      path: 'audiogroups/Effects',
    });
    const { sound: info } = await waitForSound(
      (m) => m.sound.properties.audioGroup === 'Effects',
    );
    assert.ok(info.audioGroups.includes('Effects'));
    edit(20, { audioGroup: 'audiogroup_default' });
    await waitForSound((m) => m.savedEdit === 20);
    assert.equal(yyOnDisk().audioGroupId.name, 'audiogroup_default');
  });

  it('shows, enforces and fixes assigned audio groups', async () => {
    const project = await getProject();
    const configFile = path.join(projectDir, 'stitch.config.json');
    const original = fs.readFileSync(configFile, 'utf8');
    const { folder } = sound;
    await vscode.workspace
      .getConfiguration('stitch')
      .update('groups.autoAssign', false, vscode.ConfigurationTarget.Global);
    try {
      messages.length = 0;
      fs.writeFileSync(
        configFile,
        JSON.stringify({ audioGroupAssignments: { [folder]: 'Effects' } }),
      );
      await project.gm.reconcile([configFile]);
      const { sound: info } = await waitForSound((m) => !!m.sound.assignment);
      assert.deepEqual(info.assignment, { folder, group: 'Effects' });

      edit(30, { audioGroup: 'audiogroup_default' }); // (Not a change)
      edit(31, { bitDepth: 0 });
      await waitForSound((m) => m.savedEdit === 31);
      assert.equal(yyOnDisk().bitDepth, 0);

      await act('fix-group');
      assert.equal(yyOnDisk().audioGroupId.name, 'Effects');
      await waitForSound((m) => m.sound.properties.audioGroup === 'Effects');

      edit(32, { audioGroup: 'audiogroup_default' });
      await waitForSound((m) => m.savedEdit === 32);
      assert.equal(yyOnDisk().audioGroupId.name, 'Effects');
    } finally {
      await vscode.workspace
        .getConfiguration('stitch')
        .update(
          'groups.autoAssign',
          undefined,
          vscode.ConfigurationTarget.Global,
        );
      fs.writeFileSync(configFile, original);
      await project.gm.reconcile([configFile]);
    }
  });

  it('can be revealed in the resource tree', async () => {
    const { tree } = await getWorkspace();
    await act('reveal');
    await waitFor(() => (tree as any).view.selection[0]?.asset === sound);
  });

  it('can be closed and opened again', async () => {
    editor.panel.dispose();
    assert.equal(editor.panel, undefined);
    messages.length = 0;
    await open(sound);
    await waitForSound((m) => m.sound.name === sound.name);
  });
});
