import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { copySampleProject, stitch } from './test.lib.ts';

describe('stitch rename', function () {
  let dir: string;
  const read = (file: string) => fs.readFile(path.join(dir, file), 'utf8');
  const exists = (file: string) =>
    fs.stat(path.join(dir, file)).then(
      () => true,
      () => false,
    );

  before(async function () {
    dir = await copySampleProject();
  });

  it('renames assets, with their files and the code that uses them', async function () {
    const dryRun = await stitch(
      dir,
      'rename',
      'o_parent',
      'o_base',
      '--dry-run',
    );
    assert.equal(dryRun.code, 0, dryRun.stderr);
    assert.equal(dryRun.stdout.trim(), 'scripts/Script1/Script1.gml:44:6');
    assert.ok(await exists('objects/o_parent/o_parent.yy'), 'Unchanged');

    const run = await stitch(dir, 'rename', 'o_parent', 'o_base', '--json');
    assert.equal(run.code, 0, run.stderr);
    const report = JSON.parse(run.stdout);
    assert.equal(report.kind, 'object');
    assert.deepEqual(report.folder, {
      from: 'objects/o_parent',
      to: 'objects/o_base',
    });
    assert.ok(await exists('objects/o_base/o_base.yy'));
    assert.ok(!(await exists('objects/o_parent')));
    assert.match(await read('scripts/Script1/Script1.gml'), /with o_base \{/);
    assert.match(await read('objects/o_child1/o_child1.yy'), /o_base\.yy/);

    const symbol = await stitch(dir, 'symbol', 'o_child1', '--json');
    assert.deepEqual(JSON.parse(symbol.stdout)[0].object.ancestors, ['o_base']);
  });

  it('renames scripts along with their same-named constructor', async function () {
    const created = await stitch(dir, 'create', 'script', 'Scripts/Compy');
    assert.equal(created.code, 0, created.stderr);
    await fs.writeFile(
      path.join(dir, 'scripts/Compy/Compy.gml'),
      'function Compy() constructor {\n  bark = 1;\n}\n',
    );
    const user = await stitch(dir, 'create', 'script', 'Scripts/UsesCompy');
    assert.equal(user.code, 0, user.stderr);
    await fs.writeFile(
      path.join(dir, 'scripts/UsesCompy/UsesCompy.gml'),
      'var compy = new Compy();\n',
    );

    const run = await stitch(dir, 'rename', 'Compy', 'Doggo');
    assert.equal(run.code, 0, run.stderr);
    assert.deepEqual(run.stdout.trim().split('\n'), [
      'scripts/Doggo/Doggo.gml:1:10',
      'scripts/UsesCompy/UsesCompy.gml:1:17',
    ]);
    assert.match(
      run.stderr,
      /Renamed script and constructor "Compy" to "Doggo"/,
    );
    assert.match(await read('scripts/Doggo/Doggo.gml'), /^function Doggo\(\)/);
    assert.equal(
      await read('scripts/UsesCompy/UsesCompy.gml'),
      'var compy = new Doggo();\n',
    );
  });

  it('renames functions and enum members everywhere', async function () {
    const fn = await stitch(dir, 'rename', 'global_function', 'gfun');
    assert.equal(fn.code, 0, fn.stderr);
    assert.equal(fn.stdout.trim().split('\n').length, 4);
    assert.match(await read('objects/o_object/Create_0.gml'), /^gfun\(/m);
    assert.match(await read('scripts/Script1/Script1.gml'), /function gfun\(/);

    const member = await stitch(
      dir,
      'rename',
      'SurpriseEnum.surprise',
      'shock',
    );
    assert.equal(member.code, 0, member.stderr);
    assert.match(member.stderr, /enum member "surprise" to "shock"/);
    assert.match(
      await read('scripts/Script1/Script1.gml'),
      /enum SurpriseEnum \{ shock, another_surprise \}/,
    );
    assert.match(
      await read('objects/o_object/Create_0.gml'),
      /SurpriseEnum\.shock\)/,
    );
  });

  it('renames instance variables, including inherited ones', async function () {
    const run = await stitch(dir, 'rename', 'o_child1.parent_var', 'pv');
    assert.equal(run.code, 0, run.stderr);
    assert.match(run.stderr, /declared by o_base/);
    assert.match(await read('objects/o_base/Create_0.gml'), /^pv\b/);
    assert.match(await read('objects/o_child1_child/Create_0.gml'), /\bpv\b/);
  });

  it('renames local variables found by file and line', async function () {
    const file = 'scripts/Futures/Futures.gml';
    const ambiguous = await stitch(dir, 'rename', 'i', 'idx', '--in', file);
    assert.equal(ambiguous.code, 1);
    assert.match(ambiguous.stderr, /more than one symbol/);
    assert.match(ambiguous.stderr, /Futures\.gml:38:12 {2}local variable/);

    const before = await read(file);
    const run = await stitch(dir, 'rename', 'i', 'idx', '--in', `${file}:59`);
    assert.equal(run.code, 0, run.stderr);
    const after = await read(file);
    const lines = after.split(/\r?\n/);
    // (The same function-scoped `var` on each of its loops)
    assert.match(lines[37], /for \(var idx = 0; idx < /);
    assert.match(lines[58], /for \(var idx = 0; idx < /);
    // Other functions' `i`s are left alone
    assert.match(lines[80], /for \(var i = 0;/);
    assert.equal(after.length - before.length, 14 * 2);
  });

  it('refuses invalid renames, changing nothing', async function () {
    const file = 'scripts/Script1/Script1.gml';
    const before = await read(file);
    const cases: [string[], RegExp][] = [
      [['o_child1', 'o_child2'], /already exists/],
      [['o_child1', 'gfun'], /already exists/],
      [['gfun', 'not valid'], /not a valid name/],
      [['show_debug_message', 'x'], /Built-in/],
      [['nothere', 'x'], /not an asset or global symbol/],
      [['SurpriseEnum.nope', 'x'], /no member named "nope"/],
      [['i', 'x', '--in', 'scripts/Nope.gml'], /does not exist/],
    ];
    for (const [args, message] of cases) {
      const run = await stitch(dir, 'rename', ...args);
      assert.equal(run.code, 1, args.join(' '));
      assert.match(run.stderr, message, args.join(' '));
      assert.doesNotMatch(run.stderr, / {4}at /, 'No stack trace');
    }
    assert.equal(await read(file), before);
    assert.ok(await exists('objects/o_child1/o_child1.yy'));
  });
});
