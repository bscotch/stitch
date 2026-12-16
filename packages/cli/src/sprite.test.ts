import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { GameMakerProject } from '@bscotch/gamemaker-project';
import { before, describe, it } from 'node:test';
import { copySampleProject, stitch } from './test.lib.ts';

const frames = [1, 2, 3].map((i) =>
  path.resolve(
    import.meta.dirname,
    `../../sprite-source/samples/sprite/subimage-${i}.png`,
  ),
);

describe('stitch sprite', function () {
  let dir: string;

  before(async function () {
    dir = await copySampleProject();
    // A 164x219 sprite whose frames have transparent borders
    const created = await stitch(
      dir,
      'create',
      'sprite',
      'sp_box',
      '--from',
      frames[0],
    );
    assert.equal(created.code, 0, created.stderr);
    // (There's no command for adding frames)
    const project = await GameMakerProject.open(dir);
    await project.addSpriteFrames('sp_box', frames.slice(1));
  });

  it('prints the bounds of opaque pixels', async function () {
    const result = await stitch(dir, 'sprite', 'bounds', 'sp_box');
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(result.stdout.trim().split('\n'), [
      'sp_box: 3 frames, 164x219, origin 82 109 (middle-center)',
      'frame  left  top  right  bottom',
      '0      87    37   127    86',
      '1      53    80   110    138',
      '2      43    138  87     176',
      'all    43    37   127    176',
    ]);
    const json = await stitch(dir, 'sprite', 'bounds', 'sp_box', '--json');
    const report = JSON.parse(json.stdout);
    assert.deepEqual(report.bounds, {
      left: 43,
      top: 37,
      right: 127,
      bottom: 176,
    });
    assert.equal(report.frames.length, 3);
    assert.match(report.frames[2].file, /^sprites\/sp_box\/.+\.png$/);

    const bad = await stitch(
      dir,
      'sprite',
      'bounds',
      'sp_box',
      '--tolerance',
      '255',
    );
    assert.notEqual(bad.code, 0);
    const missing = await stitch(dir, 'sprite', 'bounds', 'o_object');
    assert.match(missing.stderr, /no sprite named "o_object"/);
  });

  it('sets origins', async function () {
    const set = (...args: string[]) =>
      stitch(dir, 'sprite', 'set-origin', 'sp_box', ...args);
    let result = await set('--preset', 'Bottom Centre');
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout.trim(), '82 219 (bottom-center)');
    result = await set('85', '176', '--json');
    assert.deepEqual(JSON.parse(result.stdout), {
      sprite: 'sp_box',
      x: 85,
      y: 176,
      preset: 'custom',
    });
    result = await set('--', '-4', '8');
    assert.equal(result.stdout.trim(), '-4 8 (custom)');
    const yy = await fs.readFile(
      path.join(dir, 'sprites/sp_box/sp_box.yy'),
      'utf8',
    );
    assert.match(yy, /"origin":9,/);
    assert.match(yy, /"xorigin":-4,/);
    assert.match(yy, /"yorigin":8,/);

    for (const args of [
      [],
      ['4'],
      ['4', '5', '--preset', 'center'],
      ['1.5', '2'],
    ]) {
      assert.notEqual((await set(...args)).code, 0, args.join(' '));
    }
    assert.match(
      (await set('--preset', 'feet')).stderr,
      /not an origin preset/,
    );
  });
});
