/**
 * Texture and audio group assignments. (These tests change the sample project,
 * so they run last.)
 */
import type { Asset, GameMakerProject } from '@bscotch/gamemaker-project';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vscode from 'vscode';
import {
  getProject,
  getWorkspace,
  openDocument,
  projectUri,
  revert,
  setText,
  treeItems,
  waitFor,
} from './lib.mjs';

const configFile = projectUri('stitch.config.json').fsPath;
/** A 1x1 image */
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
let gm: GameMakerProject;
let originalConfig: string;
let count = 0;

/** Set the config's assignments, for both kinds */
async function setConfig(assignments: Record<string, string>) {
  const audio = Object.fromEntries(
    Object.entries(assignments).map(([f, g]) => [f, `audio_${g}`]),
  );
  fs.writeFileSync(
    configFile,
    JSON.stringify(
      { textureGroupAssignments: assignments, audioGroupAssignments: audio },
      null,
      2,
    ),
  );
  await gm.reconcile([configFile]);
}

async function setAutoAssign(enabled: boolean) {
  await vscode.workspace
    .getConfiguration('stitch')
    .update('groups.autoAssign', enabled, vscode.ConfigurationTarget.Global);
}

/** Create a sprite and a sound */
async function createAssets(folder: string): Promise<[Asset, Asset]> {
  const name = `e2e_groups_${count++}`;
  const source = path.join(path.dirname(gm.dir), name);
  fs.writeFileSync(`${source}.png`, png);
  fs.writeFileSync(`${source}.ogg`, '');
  return [
    await gm.createSprite(`${folder}/sp_${name}`, `${source}.png`),
    await gm.createSound(`${folder}/snd_${name}`, `${source}.ogg`),
  ];
}

const groupOf = (asset: Asset): string => {
  const yy = asset.yy as any;
  return (yy.textureGroupId ?? yy.audioGroupId).name;
};

const hasGroups = (assets: Asset[], group: string) =>
  assets.every(
    (a) => groupOf(a) === (a.isKind('sounds') ? `audio_${group}` : group),
  );

const waitForGroups = (assets: Asset[], group: string) =>
  waitFor(() => hasGroups(assets, group), {
    label: `assets to be in group ${group}`,
  });

/** Wait long enough that any automatic changes would have been made */
async function settle() {
  await new Promise((r) => setTimeout(r, 1500));
  await gm.idle();
}

describe('Texture and audio groups', function () {
  before(async function () {
    gm = (await getProject()).gm;
    originalConfig = fs.readFileSync(configFile, 'utf8');
  });

  beforeEach(async function () {
    await setAutoAssign(true);
    await setConfig({ GroupsA: 'a', GroupsB: 'b' });
  });

  after(async function () {
    fs.writeFileSync(configFile, originalConfig);
    await gm.reconcile([configFile]);
    await vscode.workspace
      .getConfiguration('stitch')
      .update(
        'groups.autoAssign',
        undefined,
        vscode.ConfigurationTarget.Global,
      );
  });

  it('assigns new assets, whether or not auto-assign is enabled', async function () {
    for (const enabled of [true, false]) {
      await setAutoAssign(enabled);
      const assets = await createAssets('GroupsA');
      assert.ok(hasGroups(assets, 'a'));
    }
  });

  it('updates moved assets, only if auto-assign is enabled', async function () {
    const assets = await createAssets('GroupsA');
    for (const asset of assets) await gm.moveAsset(asset, 'GroupsB');
    await waitForGroups(assets, 'b');
    // The group is kept if there's no assignment
    for (const asset of assets) await gm.moveAsset(asset, 'GroupsNone');
    await settle();
    assert.ok(hasGroups(assets, 'b'));
    await setAutoAssign(false);
    for (const asset of assets) await gm.moveAsset(asset, 'GroupsA');
    await settle();
    assert.ok(hasGroups(assets, 'b'));
  });

  it('updates assets changed outside of VSCode, only if auto-assign is enabled', async function () {
    const assets = await createAssets('GroupsA');
    const moveOnDisk = (to: string) => {
      for (const { yyPath } of assets) {
        const yy = fs.readFileSync(yyPath, 'utf8');
        fs.writeFileSync(
          yyPath,
          yy.replace(/folders\/\w+\.yy/, `folders/${to}.yy`),
        );
      }
    };
    moveOnDisk('GroupsB');
    await waitForGroups(assets, 'b');
    await setAutoAssign(false);
    moveOnDisk('GroupsA');
    await waitFor(() => assets.every((a) => a.folder === 'GroupsA'));
    await settle();
    assert.ok(hasGroups(assets, 'b'));
  });

  it('does not update assets when the config changes', async function () {
    const assets = await createAssets('GroupsA');
    await settle();
    await setConfig({ GroupsA: 'changed' });
    await settle();
    assert.ok(hasGroups(assets, 'a'));
    assert.ok(!gm.textureGroups.some((g) => g.name === 'changed'));
  });

  it('does not update renamed assets', async function () {
    const workspace = await getWorkspace();
    const assets = await createAssets('GroupsA');
    await settle();
    await setConfig({ GroupsA: 'changed' });
    const renamed: Asset[] = [];
    for (const asset of assets) {
      renamed.push(await workspace.renameAsset(asset, `${asset.name}_renamed`));
    }
    await settle();
    assert.ok(hasGroups(renamed, 'a'));
  });

  it('updates everything on load, only if auto-assign is enabled', async function () {
    const project = await getProject();
    const assets = await createAssets('GroupsA');
    await setConfig({ GroupsA: 'loaded' });
    await setAutoAssign(false);
    assert.equal(await project.groups.updateAll(), 0);
    assert.ok(hasGroups(assets, 'a'));
    await setAutoAssign(true);
    assert.ok((await project.groups.updateAll()) >= 2);
    assert.ok(hasGroups(assets, 'loaded'));
  });

  it('assigns sprites imported from sprite sources, whether or not auto-assign is enabled', async function () {
    const source = path.join(path.dirname(gm.dir), 'e2e-sprite-source');
    const importsConfig = path.join(
      gm.dir,
      'sprites',
      '.stitch',
      'sprites.import.json',
    );
    fs.mkdirSync(path.dirname(importsConfig), { recursive: true });
    fs.writeFileSync(
      importsConfig,
      JSON.stringify({ sources: [{ source: '../e2e-sprite-source' }] }),
    );
    // (The importer can't handle Git LFS pointers, if the sample's images
    // haven't been pulled)
    for (const sprite of gm.listAssets('sprites')) {
      for (const file of fs.readdirSync(sprite.dir)) {
        const image = path.join(sprite.dir, file);
        if (!file.endsWith('.png')) continue;
        if (fs.readFileSync(image, 'latin1').startsWith('version https://')) {
          fs.writeFileSync(image, png);
        }
      }
    }
    // (Imported sprites always start out in the "NEW" folder)
    await setConfig({ NEW: 'imported' });
    for (const enabled of [false, true]) {
      await setAutoAssign(enabled);
      const name = `sp_e2e_imported_${enabled}`;
      const dir = path.join(source, name);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, '0.png'), png);
      await vscode.commands.executeCommand('stitch.spriteSource.import');
      const sprite = await waitFor(() => gm.getAsset(name), {
        label: 'the imported sprite',
      });
      await waitForGroups([sprite], 'imported');
    }
  });

  describe('commands', function () {
    const { showErrorMessage, showInformationMessage, showQuickPick } =
      vscode.window;
    const { showInputBox } = vscode.window;
    let messages: string[];
    let errors: string[];
    /** The button to click on information messages */
    let click: string | undefined;

    beforeEach(function () {
      messages = [];
      errors = [];
      click = undefined;
      const window = vscode.window as any;
      window.showInformationMessage = (message: string) => {
        messages.push(message);
        return Promise.resolve(click);
      };
      window.showErrorMessage = (message: string) => {
        errors.push(message);
        return Promise.resolve();
      };
    });

    afterEach(function () {
      Object.assign(vscode.window, {
        showErrorMessage,
        showInformationMessage,
        showQuickPick,
        showInputBox,
      });
    });

    /** Choose an option from the next quick pick, returning all of the options */
    function choose(label: string): { options: string[] } {
      const picked: { options: string[] } = { options: [] };
      (vscode.window as any).showQuickPick = (
        items: vscode.QuickPickItem[],
      ) => {
        picked.options = items.map(
          (i) => i.label + (i.description === 'current' ? '*' : ''),
        );
        const item = items.find((i) => i.label.endsWith(label));
        assert.ok(item, `${label} is an option`);
        return Promise.resolve(item);
      };
      return picked;
    }

    async function getFolder(folder: string) {
      const workspace = await getWorkspace();
      return await waitFor(() =>
        treeItems(workspace).find(
          (i) => i.kind === 'folder' && i.path === folder,
        ),
      );
    }

    const getLenses = async (uri: vscode.Uri) =>
      (
        (await vscode.commands.executeCommand<vscode.CodeLens[]>(
          'vscode.executeCodeLensProvider',
          uri,
        )) ?? []
      ).filter((l) => l.command?.title.includes('Apply Assignments'));

    const clickLens = async ({ command }: vscode.CodeLens) =>
      await vscode.commands.executeCommand(
        command!.command,
        ...command!.arguments!,
      );

    it('updates everything, even if auto-assign is disabled', async function () {
      await setAutoAssign(false);
      const assets = await createAssets('GroupsA');
      await setConfig({ GroupsA: 'manual', GroupsUnused: 'unused' });
      await vscode.commands.executeCommand('stitch.groups.apply');
      assert.ok(hasGroups(assets, 'manual'));
      assert.ok(gm.textureGroups.some((g) => g.name === 'unused'));
      assert.match(messages[0], /Updated the texture\/audio groups of \d+/);
      await vscode.commands.executeCommand('stitch.groups.apply');
      assert.match(messages[1], /No texture\/audio groups needed/);
      assert.deepEqual(errors, []);
    });

    it('applies assignments from the config, saving it first', async function () {
      await setAutoAssign(false);
      const [sprite, sound] = await createAssets('GroupsA');
      const document = await openDocument('stitch.config.json');
      await waitFor(() => document.getText().includes('"GroupsA": "a"'));
      const lenses = await getLenses(document.uri);
      assert.deepEqual(
        lenses.map((l) => document.lineAt(l.range.start.line).text.trim()),
        ['"textureGroupAssignments": {', '"audioGroupAssignments": {'],
      );
      await setText(
        document,
        document
          .getText()
          .replace('"a"', '"lens"')
          .replace('"audio_a"', '"audio_lens"'),
      );
      assert.ok(document.isDirty);
      await clickLens(lenses[0]);
      assert.ok(!document.isDirty);
      assert.ok(hasGroups([sprite], 'lens'));
      assert.ok(hasGroups([sound], 'a'), 'Only one kind was updated');
      await clickLens(lenses[1]);
      assert.ok(hasGroups([sprite, sound], 'lens'));
      assert.deepEqual(errors, []);
    });

    it('does not apply an invalid config', async function () {
      const assets = await createAssets('GroupsA');
      const document = await openDocument('stitch.config.json');
      await waitFor(() => document.getText().includes('"GroupsA": "a"'));
      const valid = document.getText();
      try {
        for (const invalid of [
          valid.replace('"a"', '"x",,'),
          valid.replace('"a"', '3'),
        ]) {
          errors = [];
          await setText(document, invalid);
          await clickLens((await getLenses(document.uri))[0]);
          assert.equal(errors.length, 1);
          assert.match(errors[0], /stitch\.config\.json is invalid/);
          assert.ok(hasGroups(assets, 'a'));
        }
      } finally {
        await setText(document, valid);
        await document.save();
      }
    });

    it('only adds buttons to the config of a project', async function () {
      const other = projectUri('..', 'stitch.config.json');
      fs.writeFileSync(other.fsPath, fs.readFileSync(configFile));
      await vscode.workspace.openTextDocument(other);
      assert.deepEqual(await getLenses(other), []);
    });

    it('assigns groups to folders', async function () {
      const [sprite, sound] = await createAssets('GroupsA/Sub');
      const folder = await getFolder('GroupsA/Sub');
      const before = fs.readFileSync(configFile, 'utf8');

      // Existing group
      assert.ok(gm.textureGroups.some((g) => g.name === 'Default'));
      let picked = choose('Default');
      await vscode.commands.executeCommand(
        'stitch.groups.assignTexture',
        folder,
      );
      assert.ok(picked.options.includes('a') && !picked.options.includes('a*'));
      assert.ok(hasGroups([sprite], 'Default'));
      assert.equal(
        fs.readFileSync(configFile, 'utf8'),
        before.replace('"b"\n', '"b",\n    "GroupsA/Sub": "Default"\n'),
      );

      // New group
      choose('New group...');
      (vscode.window as any).showInputBox = () => Promise.resolve('audio_new');
      await vscode.commands.executeCommand('stitch.groups.assignAudio', folder);
      assert.ok(hasGroups([sound], 'new'));
      assert.ok(gm.audioGroups.some((g) => g.name === 'audio_new'));

      // Removal (so the parent's assignment applies)
      picked = choose('Remove assignment');
      await vscode.commands.executeCommand('stitch.groups.assignAudio', folder);
      assert.ok(picked.options.includes('audio_new*'));
      assert.ok(hasGroups([sound], 'a'));
      assert.deepEqual(errors, []);
    });

    it('only updates assets in assigned folders on request, if auto-assign is disabled', async function () {
      const [sprite] = await createAssets('GroupsA');
      await setAutoAssign(false);
      const folder = await getFolder('GroupsA');
      choose('Default');
      await vscode.commands.executeCommand(
        'stitch.groups.assignTexture',
        folder,
      );
      assert.equal(gm.config.textureGroupAssignments?.GroupsA, 'Default');
      await settle();
      assert.ok(hasGroups([sprite], 'a'));
      click = 'Apply Now';
      await vscode.commands.executeCommand(
        'stitch.groups.assignTexture',
        folder,
      );
      await waitForGroups([sprite], 'Default');
    });

    it('does not overwrite unsaved changes to the config', async function () {
      await createAssets('GroupsA');
      const folder = await getFolder('GroupsA');
      const document = await openDocument('stitch.config.json');
      const before = fs.readFileSync(configFile, 'utf8');
      await waitFor(() => document.getText() === before);
      await setText(document, `${before}\n`);
      try {
        choose('Default');
        await vscode.commands.executeCommand(
          'stitch.groups.assignTexture',
          folder,
        );
        assert.match(errors[0], /unsaved changes/);
        assert.equal(fs.readFileSync(configFile, 'utf8'), before);
      } finally {
        await revert(document);
      }
    });

    it('does nothing when run without a folder or config', async function () {
      for (const command of [
        'assignTexture',
        'assignAudio',
        'applyFromConfig',
      ]) {
        await vscode.commands.executeCommand(`stitch.groups.${command}`);
      }
      assert.deepEqual([...messages, ...errors], []);
    });
  });
});
