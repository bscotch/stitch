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
});
