import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { copySampleProject, stitch, stitchWithEnv } from './test.lib.ts';

describe('stitch CLI', function () {
  let dir: string;

  before(async function () {
    dir = await copySampleProject();
  });

  it('shows help', async function () {
    const run = await stitch(dir, '--help');
    assert.equal(run.code, 0);
    assert.match(run.stdout, /docs search/);
    assert.match(run.stdout, /^Usage: stitch <command>/m);
    const sub = await stitch(dir, 'check', '--help');
    assert.match(sub.stdout, /--min-severity/);
    assert.match(sub.stdout, /^ {2}stitch check o_player/m);
    const bad = await stitch(dir, 'check', '--nope');
    assert.equal(bad.code, 1);
  });

  it('names itself from STITCH_CLI_NAME', async function () {
    const env = { STITCH_CLI_NAME: 'stitch-plugin' };
    const run = await stitchWithEnv(dir, env, '--help');
    assert.equal(run.code, 0);
    assert.match(run.stdout, /^Usage: stitch-plugin <command>/m);
    assert.match(run.stdout, /`stitch-plugin <command> --help`/);
    const sub = await stitchWithEnv(dir, env, 'check', '--help');
    assert.match(sub.stdout, /^Usage: stitch-plugin check/m);
    assert.match(sub.stdout, /^ {2}stitch-plugin check o_player/m);
    assert.doesNotMatch(sub.stdout, /\bstitch check/);
  });

  it('searches and shows built-ins', async function () {
    const found = await stitch(dir, 'docs', 'search', 'array', 'sort');
    assert.equal(found.code, 0);
    assert.match(found.stdout, /^array_sort\(/);
    const none = await stitch(dir, 'docs', 'search', 'zzzqqq');
    assert.equal(none.code, 1);
    const shown = await stitch(dir, 'docs', 'show', 'array_sort', '--json');
    assert.equal(JSON.parse(shown.stdout)[0].name, 'array_sort');
    const missing = await stitch(dir, 'docs', 'show', 'array_srot');
    assert.equal(missing.code, 1);
  });

  it('filters built-in functions by type', async function () {
    const sprites = await stitch(
      dir,
      'docs',
      'search',
      '--returns',
      'Asset.GMSprite',
      '--limit',
      '0',
    );
    assert.equal(sprites.code, 0);
    assert.match(sprites.stdout, /^sprite_add\(/m);
    const sorted = await stitch(
      dir,
      'docs',
      'search',
      'sort',
      '--takes',
      'Array',
    );
    assert.match(sorted.stdout, /^array_sort\(/);
  });

  it("finds the project's functions by type", async function () {
    const run = await stitch(
      dir,
      'functions',
      '--returns',
      'Struct.Future',
      '--project-only',
      '--json',
    );
    assert.equal(run.code, 0);
    const found = JSON.parse(run.stdout) as {
      name: string;
      builtIn: boolean;
      definedAt?: string;
    }[];
    assert.ok(found.some((f) => f.name === 'future_ok'));
    assert.ok(found.every((f) => !f.builtIn && f.definedAt));
    const withBuiltIns = await stitch(dir, 'functions', 'array_p*');
    assert.match(withBuiltIns.stdout, /^array_push\(.*\(built-in\)$/m);
    const none = await stitch(dir, 'functions');
    assert.equal(none.code, 1);
  });

  it('checks the project, or parts of it', async function () {
    const all = await stitch(dir, 'check', '--json');
    assert.equal(all.code, 1, 'Fails when there are errors');
    const results = JSON.parse(all.stdout) as { code: string; file: string }[];
    assert.ok(results.some((r) => r.code === 'missing-argument'));

    const one = await stitch(dir, 'check', 'o_child1', '--json');
    assert.equal(one.code, 0);
    const files = new Set(
      (JSON.parse(one.stdout) as { file: string }[]).map((r) => r.file),
    );
    assert.ok([...files].every((f) => f.startsWith('objects/o_child1/')));
    const file = await stitch(dir, 'check', 'objects/o_child1/Create_0.gml');
    assert.match(file.stderr, /Checked 1 file:/);
    const folder = await stitch(dir, 'check', 'objects/o_child1');
    assert.equal(folder.code, 1, 'On-disk folders are not filters');
    assert.match(folder.stderr, /Not an asset, asset-tree group/);

    // Groups match their assets, including those in subgroups
    for (const name of ['Scripts/Subfolder/Subsubfolder/Deep', 'Stuff/Near']) {
      const created = await stitch(dir, 'create', 'script', name);
      assert.equal(created.code, 0, created.stderr);
    }
    const checkedFiles = async (...filters: string[]) => {
      const run = await stitch(dir, 'check', ...filters, '--json');
      assert.ok(run.code === 0 || run.code === 1, run.stderr);
      return new Set(
        (JSON.parse(run.stdout) as { file: string }[]).map((r) => r.file),
      );
    };
    const summaryOf = async (...filters: string[]) =>
      (await stitch(dir, 'check', ...filters)).stderr;
    assert.match(await summaryOf('Scripts/Subfolder'), /Checked 1 file:/);
    assert.match(await summaryOf('scripts\\subfolder/'), /Checked 1 file:/);
    assert.match(await summaryOf('Stuff', 'Deep'), /Checked 2 files:/);
    const scripts = await checkedFiles('Scripts');
    assert.ok([...scripts].every((f) => f.startsWith('scripts/')));
    assert.ok(![...scripts].some((f) => f.startsWith('scripts/Near/')));

    const badRule = await stitch(dir, 'check', '--rule', 'nonsense=warning');
    assert.equal(badRule.code, 1);
    assert.match(badRule.stderr, /Invalid --rule/);
  });

  it('creates objects and describes them', async function () {
    const created = await stitch(
      dir,
      'create',
      'object',
      'Enemies/o_bat',
      '--parent',
      'o_parent',
      '--event',
      'Step',
    );
    assert.equal(created.code, 0, created.stderr);
    assert.deepEqual(created.stdout.trim().split('\n'), [
      'objects/o_bat/Create_0.gml',
      'objects/o_bat/Step_0.gml',
    ]);
    const added = await stitch(dir, 'object', 'add-event', 'o_bat', 'Draw GUI');
    assert.equal(added.stdout.trim(), 'objects/o_bat/Draw_64.gml');

    const again = await stitch(dir, 'create', 'object', 'o_bat');
    assert.equal(again.code, 1);
    assert.match(again.stderr, /already exists/);
    assert.doesNotMatch(again.stderr, / {4}at /, 'No stack trace');

    const symbol = await stitch(dir, 'symbol', 'o_bat', '--json');
    const [report] = JSON.parse(symbol.stdout);
    assert.deepEqual(report.object.ancestors, ['o_parent']);
    assert.deepEqual(
      report.object.events.map((e: { event: string }) => e.event),
      ['Create_0', 'Step_0', 'Draw_64'],
    );
    assert.deepEqual(
      report.object.variables.map((v: { name: string }) => v.name),
      ['parent_var'],
    );
  });

  it('formats files', async function () {
    const file = 'scripts/Script1/Script1.gml';
    const before = await stitch(dir, 'format', '--check', file);
    assert.equal(before.code, 1);
    const formatted = await stitch(dir, 'format', file);
    assert.equal(formatted.code, 0);
    const afterwards = await stitch(dir, 'format', '--check', file);
    assert.equal(afterwards.code, 0);
  });

  it('formats assets and groups', async function () {
    // Scripts created by the `check` test, in `Stuff` and a Scripts subgroup
    const group = await stitch(dir, 'format', '--check', 'Scripts/Subfolder');
    assert.match(group.stderr, /^1 file:/m);
    const mixed = await stitch(
      dir,
      'format',
      '--check',
      'Stuff',
      'Near',
      'Deep',
    );
    assert.match(mixed.stderr, /^2 files:/m, 'Each file is formatted once');
    const asset = await stitch(dir, 'format', '--check', 'o_child1');
    assert.match(asset.stderr, /^1 file:/m);

    const folder = await stitch(dir, 'format', '--check', 'objects/o_child1');
    assert.equal(folder.code, 1, 'On-disk folders are not filters');
    assert.match(folder.stderr, /Not an asset, asset-tree group/);

    // .gml files outside of any project can still be formatted
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'stitch-gml-'));
    try {
      const loose = path.join(outside, 'loose.gml');
      await fs.writeFile(loose, 'var  a=1;\n');
      const run = await stitch(outside, 'format', loose);
      assert.equal(run.code, 0, run.stderr);
      assert.match(run.stderr, /^1 file: 1 formatted/m);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });
});

describe('stitch symbol --refs', function () {
  let dir: string;

  before(async function () {
    dir = await copySampleProject();
  });

  it('lists references to a member by name', async function () {
    const run = await stitch(
      dir,
      'symbol',
      'o_parent.parent_var',
      '--refs',
      '--json',
    );
    assert.equal(run.code, 0);
    const [report] = JSON.parse(run.stdout);
    assert.equal(report.name, 'o_parent.parent_var');
    assert.equal(report.references, report.refs.length);
    assert.deepEqual(report.refs, [
      {
        file: 'objects/o_child1_child/Create_0.gml',
        line: 4,
        column: 20,
        text: 'show_debug_message(parent_var);',
      },
      {
        file: 'objects/o_parent/Create_0.gml',
        line: 1,
        column: 1,
        text: 'parent_var = "Parent!"',
        declaration: true,
        write: true,
      },
      {
        file: 'scripts/Script1/Script1.gml',
        line: 45,
        column: 2,
        text: 'parent_var = "hello";',
        write: true,
      },
    ]);
  });

  it('names inherited members by the object that declares them', async function () {
    const run = await stitch(dir, 'symbol', 'o_child1.parent_var', '--refs');
    assert.equal(run.code, 0);
    assert.match(run.stdout, /^o_parent\.parent_var \(variable\)/);
    assert.match(run.stdout, /References \(3\):/);
    assert.match(
      run.stdout,
      /scripts\/Script1\/Script1\.gml:45:2 {2}parent_var = "hello"; {2}\[write\]/,
    );
  });

  it('lists references to globals, marking the declaration', async function () {
    const run = await stitch(dir, 'symbol', 'GlobalConstructor', '--refs');
    assert.equal(run.code, 0);
    assert.match(
      run.stdout,
      /scripts\/Script1\/Script1\.gml:18:10 {2}function GlobalConstructor .*\[declaration\]/,
    );
    assert.match(
      run.stdout,
      /scripts\/Script1\/Script1\.gml:29:17 {2}var const = new GlobalConstructor\(\);/,
    );
  });

  it('only counts references without --refs', async function () {
    const run = await stitch(dir, 'symbol', 'GlobalConstructor');
    assert.match(run.stdout, /References: 5/);
    assert.doesNotMatch(run.stdout, /Script1\.gml:29:17/);
  });
});
