import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { promisify } from 'node:util';
import { copySampleProject, stitchWithEnv, type Run } from './test.lib.ts';

interface Result {
  file: string;
  line: number;
  code: string;
  message: string;
}

describe('stitch check --since', function () {
  /** A git repository, with the project in a subfolder */
  let repo: string;
  let dir: string;
  /** Where the CLI puts its temp files */
  let tmp: string;

  const git = async (...args: string[]) =>
    (
      await promisify(execFile)(
        'git',
        ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
        { cwd: repo },
      )
    ).stdout;
  const check = (...args: string[]): Promise<Run> =>
    stitchWithEnv(dir, { TMPDIR: tmp, TEMP: tmp, TMP: tmp }, 'check', ...args);
  const newProblems = async (...args: string[]) => {
    const run = await check('--since', 'HEAD', '--json', ...args);
    assert.ok(run.code === 0 || run.code === 1, run.stderr);
    return JSON.parse(run.stdout) as Result[];
  };
  const script = (name: string) =>
    path.join(dir, `scripts/${name}/${name}.gml`);
  const write = (name: string, text: string) =>
    fs.writeFile(script(name), text);

  before(async function () {
    repo = await copySampleProject();
    dir = path.join(repo, 'game');
    tmp = path.join(repo, 'tmp');
    const files = await fs.readdir(repo);
    await fs.mkdir(dir);
    await fs.mkdir(tmp);
    for (const file of files) {
      await fs.rename(path.join(repo, file), path.join(dir, file));
    }
    for (const name of ['SinceHelper', 'SinceUser']) {
      const created = await stitchWithEnv(dir, {}, 'create', 'script', name);
      assert.equal(created.code, 0, created.stderr);
    }
    await write('SinceHelper', 'function since_helper() {\n\treturn 1;\n}\n');
    await write(
      'SinceUser',
      'function since_user() {\n\treturn since_helper() + since_missing;\n}\n',
    );
    await fs.writeFile(path.join(repo, '.gitignore'), 'tmp/\n');
    await git('init', '-q');
    await git('add', '-A');
    await git('commit', '-q', '-m', 'Initial');
  });

  it('reports nothing for an unchanged project', async function () {
    const plain = await check();
    assert.equal(plain.code, 1, 'The project has errors');
    const run = await check('--since', 'HEAD');
    assert.equal(run.code, 0, run.stderr);
    assert.equal(run.stdout, '');
    assert.match(
      run.stderr,
      /^Checked \d+ files: no new problems since HEAD \(\d+ existing problems hidden, 0 fixed\)\.$/m,
    );
    assert.deepEqual(await newProblems(), []);
  });

  it('fails without a repository or commit to compare with', async function () {
    const badRef = await check('--since', 'no-such-branch');
    assert.equal(badRef.code, 1);
    assert.match(badRef.stderr, /"no-such-branch" is not a commit/);
    const outside = await copySampleProject();
    // Not in the test repo, and (as a temp folder) hopefully in no other
    const noRepo = await stitchWithEnv(
      outside,
      { GIT_CEILING_DIRECTORIES: path.dirname(outside) },
      'check',
      '--since',
      'HEAD',
    );
    assert.equal(noRepo.code, 1);
    assert.match(noRepo.stderr, /needs a git repository/);
  });

  it('reports only new problems, wherever they are', async function () {
    // Move the existing problems down, and add one
    await write(
      'SinceUser',
      '// Added\n\nfunction since_user() {\n\treturn since_helper() + since_missing;\n}\nsince_new_problem = since_also_missing;\n',
    );
    let results = await newProblems();
    assert.ok(results.length);
    assert.ok(
      results.every(
        (r) => r.file === 'scripts/SinceUser/SinceUser.gml' && r.line === 6,
      ),
      JSON.stringify(results),
    );

    // Staged changes count too, and so do problems in files that didn't change
    await git('add', '-A');
    await write('SinceHelper', '// Nothing here anymore\n');
    results = await newProblems();
    const broken = results.filter((r) => r.line === 4);
    assert.equal(broken.length, 1, JSON.stringify(results));
    assert.match(broken[0].message, /since_helper/);

    // Filters and severities apply to the new problems
    assert.deepEqual(await newProblems('SinceHelper'), []);
    assert.equal((await newProblems('SinceUser')).length, results.length);
    const run = await check('--since', 'HEAD', '--min-severity', 'error');
    assert.match(
      run.stderr,
      /since HEAD \(\d+ existing problems? hidden, \d+ fixed\)/,
    );

    // Fixing problems is noted, for the files reported on
    await write(
      'SinceUser',
      'function since_user() {\n\treturn since_helper();\n}\n',
    );
    const fixedRun = await check('--since', 'HEAD');
    assert.match(fixedRun.stderr, /hidden, [1-9]\d* fixed\)/);
    const elsewhere = await check('--since', 'HEAD', 'SinceHelper');
    assert.match(elsewhere.stderr, /hidden, 0 fixed\)/);

    // Untracked files are new
    const created = await stitchWithEnv(
      dir,
      {},
      'create',
      'script',
      'SinceNew',
    );
    assert.equal(created.code, 0, created.stderr);
    await write('SinceNew', 'since_untracked = since_nowhere;\n');
    results = await newProblems('SinceNew');
    assert.ok(results.length);

    // Compared with a commit that has all that, nothing is new
    await git('add', '-A');
    await git('commit', '-q', '-m', 'Changes');
    assert.deepEqual(await newProblems(), []);
    assert.ok((await newProblems('--since', 'HEAD~1')).length);
  });

  it('uses the current settings for both versions', async function () {
    const config = path.join(dir, 'stitch.config.json');
    const before = await fs.readFile(config, 'utf8');
    await fs.writeFile(
      config,
      JSON.stringify({ diagnostics: { missingDocs: 'warning' } }),
    );
    const all = JSON.parse((await check('--json')).stdout) as Result[];
    assert.ok(all.some((r) => r.code === 'missing-docs'));
    assert.deepEqual(await newProblems(), []);
    await fs.writeFile(config, before);
  });

  it('compares two commits', async function () {
    // HEAD~1 is the initial commit, HEAD has the changes
    const between = await newProblems('--since', 'HEAD~1', '--until', 'HEAD');
    assert.deepEqual(between, await newProblems('--since', 'HEAD~1'));
    assert.ok(between.length);

    // What's on disk plays no part
    await write('SinceUser', 'since_on_disk_only = since_nowhere_at_all;\n');
    assert.deepEqual(
      await newProblems('--since', 'HEAD~1', '--until', 'HEAD'),
      between,
    );
    const filtered = await newProblems(
      '--since',
      'HEAD~1',
      '--until',
      'HEAD',
      'SinceUser',
    );
    assert.ok(filtered.every((r) => !r.message.includes('on_disk_only')));
    await git('checkout', '--', '.');

    const same = await check('--since', 'HEAD', '--until', 'HEAD');
    assert.equal(same.code, 0, same.stderr);
    assert.match(
      same.stderr,
      /no new problems in HEAD since HEAD \(\d+ existing problems hidden, 0 fixed\)/,
    );

    // Backwards, what was fixed is new
    const backwards = await newProblems('--since', 'HEAD', '--until', 'HEAD~1');
    assert.ok(
      backwards.some((r) => r.message.includes('since_missing')),
      JSON.stringify(backwards),
    );
    const forwards = await check('--since', 'HEAD~1', '--until', 'HEAD');
    assert.match(forwards.stderr, /hidden, [1-9]\d* fixed\)/);

    const alone = await check('--until', 'HEAD');
    assert.equal(alone.code, 1);
    assert.match(alone.stderr, /--until needs --since/);
    const badRef = await check('--since', 'HEAD', '--until', 'no-such-ref');
    assert.equal(badRef.code, 1);
    assert.match(badRef.stderr, /--until: "no-such-ref" is not a commit/);
  });

  it('leaves the repository alone and cleans up', async function () {
    await write('SinceHelper', 'since_staged = 1;\n');
    await git('add', '-A');
    await write('SinceUser', 'since_unstaged = 1;\n');
    const stale = path.join(tmp, 'stitch-check-stale');
    const other = path.join(tmp, 'stitch-other');
    for (const folder of [stale, other]) {
      await fs.mkdir(folder);
      const old = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
      await fs.utimes(folder, old, old);
    }
    const fresh = path.join(tmp, 'stitch-check-fresh');
    await fs.mkdir(fresh);

    const state = async () => ({
      status: await git('status', '--porcelain'),
      index: (await fs.readFile(path.join(repo, '.git/index'))).toString('hex'),
      worktrees: await git('worktree', 'list'),
      refs: await git('for-each-ref'),
    });
    const before = await state();
    assert.ok((await newProblems()).length);
    assert.ok(
      (await newProblems('--since', 'HEAD~1', '--until', 'HEAD')).length,
    );
    // Also when the check fails partway
    const failed = await check('--since', 'HEAD', '--spec', 'no-such-spec.xml');
    assert.equal(failed.code, 1);
    assert.deepEqual(await state(), before);
    assert.deepEqual(
      (await fs.readdir(tmp)).sort(),
      ['stitch-check-fresh', 'stitch-other'],
      'Only temp folders left behind long ago are removed, with its own',
    );
  });
});
