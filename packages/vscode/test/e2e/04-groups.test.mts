/**
 * Texture and audio group assignments. (These tests change the sample project,
 * so they run last.)
 */
import type { Asset, GameMakerProject } from '@bscotch/gamemaker-project';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vscode from 'vscode';
import { getProject, getWorkspace, projectUri, waitFor } from './lib.mjs';

const configFile = projectUri('stitch.config.json').fsPath;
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
  // Enough of a PNG for its size to be read
  const png = Buffer.alloc(33);
  png.write('\x89PNG\r\n\x1a\n', 0, 'latin1');
  png.write('IHDR', 12, 'latin1');
  png.writeUInt32BE(8, 16);
  png.writeUInt32BE(8, 20);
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
});
