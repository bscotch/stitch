import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { copySampleProject, sampleProject, stitch } from './test.lib.ts';

const samples = path.dirname(sampleProject);

describe('stitch create', function () {
  let dir: string;

  before(async function () {
    dir = await copySampleProject();
  });

  it('creates sprites from PNGs', async function () {
    const png = (await fs.readdir(path.join(dir, 'sprites/sp_new'))).find((f) =>
      f.endsWith('.png'),
    )!;
    const run = await stitch(
      dir,
      'create',
      'sprite',
      'Art/sp_bat',
      '--from',
      path.join(dir, 'sprites/sp_new', png),
      '--json',
    );
    assert.equal(run.code, 0, run.stderr);
    const report = JSON.parse(run.stdout);
    assert.equal(report.asset, 'sp_bat');
    assert.equal(report.files[0], 'sprites/sp_bat/sp_bat.yy');
    assert.ok(report.files.some((f: string) => f.endsWith('.png')));
    const assets = await stitch(dir, 'assets', '--folder', 'Art');
    assert.match(assets.stdout, /sprites\tsp_bat\tArt/);

    // The project's naming rules (stitch.config.json) apply
    const badName = await stitch(
      dir,
      'create',
      'sprite',
      'bat',
      '--from',
      path.join(dir, 'sprites/sp_new', png),
    );
    assert.equal(badName.code, 1);
    assert.match(badName.stderr, /newSpriteRules/);
    const missing = await stitch(
      dir,
      'create',
      'sprite',
      'sp_x',
      '--from',
      'nope.png',
    );
    assert.match(missing.stderr, /nope\.png does not exist/);
  });

  it('creates sounds from audio files', async function () {
    const run = await stitch(
      dir,
      'create',
      'sound',
      'Audio/sfx_jump',
      '--from',
      path.join(samples, 'sounds/sfx_collect_rise.wav'),
    );
    assert.equal(run.code, 0, run.stderr);
    assert.deepEqual(run.stdout.trim().split('\n'), [
      'sounds/sfx_jump/sfx_jump.yy',
      'sounds/sfx_jump/sfx_jump.wav',
    ]);
  });

  it('creates rooms and shaders', async function () {
    const room = await stitch(dir, 'create', 'room', 'Levels/rm_two');
    assert.equal(room.code, 0, room.stderr);
    assert.equal(room.stdout.trim(), 'rooms/rm_two/rm_two.yy');
    const yyp = await fs.readFile(path.join(dir, 'project.yyp'), 'utf8');
    assert.match(yyp, /"roomId":\{"name":"rm_two"/, 'In the room order');

    const shader = await stitch(dir, 'create', 'shader', 'sh_outline');
    assert.equal(shader.code, 0, shader.stderr);
    assert.deepEqual(shader.stdout.trim().split('\n'), [
      'shaders/sh_outline/sh_outline.yy',
      'shaders/sh_outline/sh_outline.fsh',
      'shaders/sh_outline/sh_outline.vsh',
    ]);
  });

  it('refuses paths that look like they were meant for existing folders', async function () {
    const first = await stitch(
      dir,
      'create',
      'script',
      'Scripts/Gameplay/Compy/Compy',
      '--json',
    );
    assert.equal(first.code, 0, first.stderr);
    assert.deepEqual(JSON.parse(first.stdout).createdFolders, [
      'Scripts/Gameplay',
      'Scripts/Gameplay/Compy',
    ]);

    // Missing the top-level "Scripts" folder
    const missed = await stitch(
      dir,
      'create',
      'object',
      'Gameplay/Compy/o_compy',
    );
    assert.notEqual(missed.code, 0);
    assert.match(
      missed.stderr,
      /Did you mean Scripts\/Gameplay\/Compy\/o_compy\?/,
    );
    assert.match(missed.stderr, /--new-folder/);
    await assert.rejects(fs.access(path.join(dir, 'objects/o_compy')));

    // ... unless asked for
    const forced = await stitch(
      dir,
      'create',
      'object',
      'Gameplay/Compy/o_compy',
      '--new-folder',
    );
    assert.equal(forced.code, 0, forced.stderr);
    assert.deepEqual(forced.stderr.trim().split('\n'), [
      'Created folder: Gameplay',
      'Created folder: Gameplay/Compy',
    ]);
    assert.equal(forced.stdout.trim(), 'objects/o_compy/Create_0.gml');

    // Existing folders aren't reported as created
    const again = await stitch(
      dir,
      'create',
      'script',
      'Scripts/Gameplay/Compy/CompyBark',
      '--json',
    );
    assert.equal(again.code, 0, again.stderr);
    assert.deepEqual(JSON.parse(again.stdout).createdFolders, []);
  });

  it('checks object events before creating the object', async function () {
    const bad = await stitch(
      dir,
      'create',
      'object',
      'o_events',
      '--event',
      'clean upp',
    );
    assert.notEqual(bad.code, 0);
    assert.match(bad.stderr, /Did you mean "Clean Up"\?/);
    await assert.rejects(fs.access(path.join(dir, 'objects/o_events')));

    const good = await stitch(
      dir,
      'create',
      'object',
      'o_events',
      '--event',
      'Clean Up',
      '--event',
      'draw gui',
    );
    assert.equal(good.code, 0, good.stderr);
    assert.deepEqual(good.stdout.trim().split('\n').sort(), [
      'objects/o_events/CleanUp_0.gml',
      'objects/o_events/Create_0.gml',
      'objects/o_events/Draw_64.gml',
    ]);
  });

  it('creates rooms with instances', async function () {
    const missing = await stitch(
      dir,
      'create',
      'room',
      'rm_bad',
      '--instance',
      'o_nope',
    );
    assert.notEqual(missing.code, 0);
    await assert.rejects(fs.access(path.join(dir, 'rooms/rm_bad')));

    const room = await stitch(
      dir,
      'create',
      'room',
      'rm_init',
      '--instance',
      'o_object',
      '--instance',
      'o_parent',
    );
    assert.equal(room.code, 0, room.stderr);
    const yy = await fs.readFile(
      path.join(dir, 'rooms/rm_init/rm_init.yy'),
      'utf8',
    );
    assert.match(yy, /"name":"Instances"/);
    assert.match(yy, /"objectId":\{"name":"o_object"/);
    assert.match(yy, /"objectId":\{"name":"o_parent"/);
  });

  it('adds instances to rooms', async function () {
    const added = await stitch(
      dir,
      'room',
      'add-instance',
      'Room1',
      'o_object',
      '--layer',
      'Doors',
      '--x',
      '32',
      '--y=-8.5',
      '--creation-code',
      '--json',
    );
    assert.equal(added.code, 0, added.stderr);
    const report = JSON.parse(added.stdout);
    assert.match(report.instance, /^inst_/);
    assert.deepEqual(
      { ...report, instance: undefined },
      {
        room: 'Room1',
        instance: undefined,
        object: 'o_object',
        layer: 'Doors',
        x: 32,
        y: -8.5,
        creationCodeFile: `rooms/Room1/InstanceCreationCode_${report.instance}.gml`,
      },
    );
    assert.equal(
      await fs.readFile(path.join(dir, report.creationCodeFile), 'utf8'),
      '',
    );

    // Plain output is the ID alone, without creation code
    const plain = await stitch(
      dir,
      'room',
      'add-instance',
      'Room1',
      'o_parent',
    );
    assert.equal(plain.code, 0, plain.stderr);
    assert.match(plain.stdout.trim(), /^inst_[A-Za-z0-9]+$/);

    const badX = await stitch(
      dir,
      'room',
      'add-instance',
      'Room1',
      'o_object',
      '--x',
      'left',
    );
    assert.notEqual(badX.code, 0);
    assert.match(badX.stderr, /--x must be a number/);
    const badObject = await stitch(
      dir,
      'room',
      'add-instance',
      'Room1',
      'Room1',
    );
    assert.notEqual(badObject.code, 0);
  });
});
