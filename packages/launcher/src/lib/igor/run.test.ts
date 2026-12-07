import assert from 'node:assert/strict';
import { chmod, readFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, it } from 'node:test';
import { put, sandboxedOs, testOptions, tmpDir } from '../../test/helpers.ts';
import type { InstalledRuntime } from '../runtimes.ts';
import { isLauncherError } from '../errors.ts';
import { prepareIgorCommand, runIgor } from './run.ts';

/**
 * A fake Igor (a shell script) that prints the output of a game that
 * crashes, or one that keeps running in a child process (like the game Igor
 * starts) until it's stopped.
 */
async function fakeIgor(root: string) {
  const dir = path.join(root, 'runtime');
  const igorPath = path.join(dir, 'bin', 'igor', 'linux', 'x64', 'Igor');
  const pidFile = path.join(root, 'game.pid');
  await put(
    igorPath,
    [
      '#!/bin/sh',
      'echo "Igor complete."',
      // (Building takes a while)
      'if [ -n "$FAKE_IGOR_BUILD_SECONDS" ]; then sleep "$FAKE_IGOR_BUILD_SECONDS"; fi',
      'echo "Run_Start"',
      'if [ "$FAKE_IGOR" = "crash" ]; then',
      '  echo "ERROR!!! :: ##########################################"',
      '  echo "ERROR in action number 1"',
      '  echo "of Create Event for object o_a:"',
      '  echo "Oops"',
      '  echo " at gml_Object_o_a_Create_0 (line 2) - oops();"',
      '  echo "##########################################"',
      '  echo "gml_Object_o_a_Create_0 (line 2) - oops();"',
      '  echo ""',
      '  echo "./game exited with non-zero status (1)"',
      '  exit 0',
      'fi',
      'sleep 60 &',
      `echo $! > "${pidFile}"`,
      'echo "game started"',
      'wait',
    ].join('\n'),
  );
  await chmod(igorPath, 0o755);
  const runtime: InstalledRuntime = {
    version: '2026.100.0.1',
    directory: dir,
    igorPath,
    programDirName: 'GameMakerStudio2-Beta',
    modules: [],
    isActive: true,
  };
  const project = path.join(root, 'project', 'project.yyp');
  await put(project, '{}');
  return { runtime, project, pidFile };
}

function isRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function gamePid(pidFile: string) {
  for (let i = 0; i < 100; i++) {
    const text = await readFile(pidFile, 'utf8').catch(() => '');
    if (text.trim()) return Number(text);
    await sleep(50);
  }
  throw new Error('The fake game never started');
}

const skip = process.platform === 'win32' ? 'Uses a shell script' : false;

describe('Running Igor', { skip }, () => {
  async function setup() {
    const root = await tmpDir();
    const fake = await fakeIgor(root);
    const options = testOptions(root, undefined, { os: sandboxedOs() });
    const igor = {
      project: fake.project,
      runtime: fake.runtime,
      userDir: path.join(root, 'user'),
    };
    return { ...fake, options, igor };
  }

  it('builds the config from the Stitch config, checking that it exists', async () => {
    const { options, igor, project } = await setup();
    await put(
      project,
      '{"configs":{"children":[{"children":[],"name":"Dev",},],"name":"Default",},}',
    );
    const configFile = path.join(path.dirname(project), 'stitch.config.json');

    await put(configFile, '{"run":{"config":"Dev"}}');
    const prepared = await prepareIgorCommand(igor, options);
    assert.equal(prepared.config, 'Dev');
    assert.ok(prepared.args.includes('--config=Dev'), prepared.args.join(' '));
    assert.equal(
      (await prepareIgorCommand({ ...igor, config: 'Default' }, options))
        .config,
      'Default',
    );

    await put(configFile, '{"run":{"config":"Nope"}}');
    await assert.rejects(prepareIgorCommand(igor, options), (err) => {
      assert.ok(isLauncherError(err, 'INVALID_OPTION'));
      assert.match(err.message, /no config named "Nope".*run\.config/);
      assert.deepEqual(err.data.allowed, ['Default', 'Dev']);
      return true;
    });
  });

  it('reports lines, errors and the exit code of the game', async () => {
    const { options, igor } = await setup();
    process.env.FAKE_IGOR = 'crash';
    try {
      const lines: string[] = [];
      const result = await runIgor(
        { ...igor, onLine: (line) => lines.push(line) },
        options,
      );
      assert.equal(result.exitCode, 0);
      assert.equal(result.timedOut, false);
      assert.ok(lines.includes('Run_Start'));
      assert.equal(result.output.gameExitCode, 1);
      assert.equal(result.output.runtimeErrors[0]?.message, 'Oops');
      assert.deepEqual(result.output.runtimeErrors[0]?.stack, [
        { frame: 'gml_Object_o_a_Create_0', line: 2, source: 'oops();' },
      ]);
    } finally {
      delete process.env.FAKE_IGOR;
    }
  });

  it('stops Igor and the game after a timeout', async () => {
    const { options, igor, pidFile } = await setup();
    const started = Date.now();
    const result = await runIgor({ ...igor, timeoutMs: 1000 }, options);
    assert.equal(result.timedOut, true);
    assert.ok(Date.now() - started < 10_000, 'Stops well before the game');
    const pid = await gamePid(pidFile);
    await sleep(100);
    assert.equal(isRunning(pid), false, 'The game was stopped');
  });

  it('stops Igor and the game once the game has run for a while', async () => {
    const { options, igor, pidFile } = await setup();
    process.env.FAKE_IGOR_BUILD_SECONDS = '1';
    try {
      const started = Date.now();
      const result = await runIgor({ ...igor, gameTimeoutMs: 500 }, options);
      const elapsed = Date.now() - started;
      assert.equal(result.timedOut, true);
      assert.equal(result.aborted, false);
      assert.ok(
        elapsed >= 1500,
        `Counted from the game's start (${elapsed}ms)`,
      );
      assert.ok(elapsed < 10_000, 'Stops well before the game');
      const pid = await gamePid(pidFile);
      await sleep(100);
      assert.equal(isRunning(pid), false, 'The game was stopped');
    } finally {
      delete process.env.FAKE_IGOR_BUILD_SECONDS;
    }
  });

  it('stops Igor and the game when aborted', async () => {
    const { options, igor, pidFile } = await setup();
    const controller = new AbortController();
    const running = runIgor(
      {
        ...igor,
        signal: controller.signal,
        onLine: (line) => {
          if (line === 'game started') controller.abort();
        },
      },
      options,
    );
    const result = await running;
    assert.equal(result.aborted, true);
    assert.equal(result.timedOut, false);
    const pid = await gamePid(pidFile);
    await sleep(100);
    assert.equal(isRunning(pid), false, 'The game was stopped');
  });
});
