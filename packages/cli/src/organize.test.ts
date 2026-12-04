import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { copySampleProject, stitch } from './test.lib.ts';

describe('stitch delete, move, folder and object', function () {
  let dir: string;
  const exists = (file: string) =>
    fs.stat(path.join(dir, file)).then(
      () => true,
      () => false,
    );
  const assetsIn = async (folder: string) => {
    const run = await stitch(dir, 'assets', '--folder', folder, '--json');
    return (JSON.parse(run.stdout) as { name: string }[]).map((a) => a.name);
  };
  const describeObject = async (name: string) => {
    const run = await stitch(dir, 'symbol', name, '--json');
    return JSON.parse(run.stdout)[0].object;
  };

  before(async function () {
    dir = await copySampleProject();
  });

  it('lists what uses assets before deleting them', async function () {
    const dryRun = await stitch(
      dir,
      'delete',
      'o_parent',
      '--dry-run',
      '--json',
    );
    assert.equal(dryRun.code, 0, dryRun.stderr);
    const report = JSON.parse(dryRun.stdout);
    assert.equal(report.deleted, false);
    const usedBy = report.used[0].usedBy;
    assert.deepEqual(usedBy.map((u: { asset: string }) => u.asset).sort(), [
      'Script1',
      'o_child1',
      'o_child2',
    ]);
    assert.deepEqual(
      usedBy.find((u: { asset: string }) => u.asset === 'Script1'),
      {
        asset: 'Script1',
        relationship: 'code',
        locations: ['scripts/Script1/Script1.gml:44'],
      },
    );

    const blocked = await stitch(dir, 'delete', 'o_parent');
    assert.equal(blocked.code, 1);
    assert.match(blocked.stderr, /Deleted nothing/);
    assert.match(
      blocked.stderr,
      /Script1 \(code: scripts\/Script1\/Script1\.gml:44\)/,
    );
    assert.ok(await exists('objects/o_parent/o_parent.yy'));

    const unknown = await stitch(dir, 'delete', 'o_nope');
    assert.equal(unknown.code, 1);
    assert.match(unknown.stderr, /no asset named "o_nope"/);
  });

  it('deletes assets that are still used with --force', async function () {
    const run = await stitch(dir, 'delete', 'o_parent', '--force');
    assert.equal(run.code, 0, run.stderr);
    assert.equal(run.stdout.trim(), 'objects\to_parent');
    assert.match(run.stderr, /Code that still refers to them/);
    assert.doesNotMatch(run.stderr, /o_child1/, 'Parents were unset');
    assert.ok(!(await exists('objects/o_parent')));
    assert.deepEqual((await describeObject('o_child1')).ancestors, []);
  });

  it('moves assets and folders', async function () {
    const created = await stitch(dir, 'folder', 'create', 'Gameplay/Enemies');
    assert.equal(created.stdout.trim(), 'Gameplay/Enemies');
    const moved = await stitch(
      dir,
      'move',
      'o_child1',
      'o_child2',
      'Gameplay/Enemies',
    );
    assert.equal(moved.code, 0, moved.stderr);
    assert.deepEqual((await assetsIn('Gameplay/Enemies')).sort(), [
      'o_child1',
      'o_child2',
    ]);

    const renamed = await stitch(
      dir,
      'folder',
      'rename',
      'Gameplay',
      'Game/Play',
    );
    assert.equal(renamed.code, 0, renamed.stderr);
    assert.deepEqual(await assetsIn('Gameplay'), []);
    assert.deepEqual((await assetsIn('Game/Play/Enemies')).sort(), [
      'o_child1',
      'o_child2',
    ]);

    const notEmpty = await stitch(dir, 'folder', 'delete', 'Game');
    assert.equal(notEmpty.code, 1);
    assert.match(notEmpty.stderr, /stitch delete --folder "Game"/);
    const missing = await stitch(dir, 'folder', 'delete', 'Nope');
    assert.match(missing.stderr, /no folder "Nope"/);
  });

  it("changes objects' sprites and events", async function () {
    const set = await stitch(dir, 'object', 'set-sprite', 'o_child1', 'sp_new');
    assert.equal(set.code, 0, set.stderr);
    assert.equal((await describeObject('o_child1')).sprite, 'sp_new');
    await stitch(dir, 'object', 'set-sprite', 'o_child1');
    assert.equal((await describeObject('o_child1')).sprite, undefined);

    await stitch(dir, 'object', 'add-event', 'o_child1', 'Step', 'Draw GUI');
    const removed = await stitch(
      dir,
      'object',
      'remove-event',
      'o_child1',
      'Step',
      'Draw_64',
    );
    assert.equal(removed.code, 0, removed.stderr);
    assert.deepEqual(
      (await describeObject('o_child1')).events.map(
        (e: { event: string }) => e.event,
      ),
      ['Create_0'],
    );
    assert.ok(!(await exists('objects/o_child1/Step_0.gml')));
    const missing = await stitch(
      dir,
      'object',
      'remove-event',
      'o_child1',
      'Step',
    );
    assert.equal(missing.code, 1);
    assert.match(missing.stderr, /has no "Step" event\. Its events: Create/);
  });

  it('deletes folders with their assets', async function () {
    const run = await stitch(dir, 'delete', '--folder', 'Game', '--force');
    assert.equal(run.code, 0, run.stderr);
    assert.match(run.stderr, /Deleted 2 assets and 1 folder/);
    assert.ok(!(await exists('objects/o_child1')));
    const folders = await stitch(dir, 'assets', '--folder', 'Game');
    assert.equal(folders.stdout.trim(), '');
  });
});
