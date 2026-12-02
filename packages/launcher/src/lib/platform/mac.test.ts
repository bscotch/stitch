import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, symlink } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { testOptions, tmpDir } from '../../test/helpers.ts';
import { igorCacheKey } from '../igor/cache.ts';
import { stopIgorRunner } from '../igor/run.ts';
import { resolveOptions } from '../options.ts';
import {
  isMacVmRunnerExecutable,
  isMacYycExecutable,
  isProjectMacRunner,
  parseLsofExecutable,
  parsePkgSignature,
  yoyoGamesTeamId,
} from './mac.ts';

/*
 * Every fixture in this file is made up (fake versions, paths, PIDs, dates
 * and fingerprints). They're shaped like the real output of `pkgutil`,
 * `lsof` and `ps` on macOS, so the parsers can be tested on any machine.
 * The only real value used is YoYo Games' Team ID, which the code checks.
 */

/** Stand-in for `pkgutil --check-signature` output for a signed GameMaker pkg */
const fakeSignedPkgOutput = `Package "GameMaker-9999.0.0.1.pkg":
   Status: signed by a developer certificate issued by Apple for distribution
   Notarization: trusted by the Apple notary service
   Signed with a trusted timestamp on: 2000-01-01 00:00:00 +0000
   Certificate Chain:
    1. Developer ID Installer: YoYo Games Ltd (${yoyoGamesTeamId})
       Expires: 2000-01-01 00:00:00 +0000
       SHA256 Fingerprint:
           00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00
           00 00 00 00 00 00 00 00 00 00
       ------------------------------------------------------------------------
    2. Developer ID Certification Authority
       Expires: 2000-01-01 00:00:00 +0000
       ------------------------------------------------------------------------
    3. Apple Root CA
       Expires: 2000-01-01 00:00:00 +0000
`;

/** Stand-in paths, under a root that can't exist on a real Mac */
const fakeIdeApp = '/fake-root/Applications/GameMaker Beta.app';
const fakeRuntime = '/fake-root/runtimes/runtime-9999.0.0.1';

describe('macOS pkg signatures', function () {
  it('parses a signed, notarized YoYo Games pkg', function () {
    assert.deepEqual(parsePkgSignature(fakeSignedPkgOutput), {
      signed: true,
      notarized: true,
      signer: `Developer ID Installer: YoYo Games Ltd (${yoyoGamesTeamId})`,
      teamId: yoyoGamesTeamId,
    });
  });

  it('parses an unsigned pkg', function () {
    assert.deepEqual(
      parsePkgSignature(
        `Package "fake-unsigned.pkg":\n   Status: no signature\n`,
      ),
      { signed: false, notarized: false, signer: undefined, teamId: undefined },
    );
  });

  it("reports another developer's team ID", function () {
    const other = fakeSignedPkgOutput.replace(
      `YoYo Games Ltd (${yoyoGamesTeamId})`,
      'Fake Developer (FAKETEAM01)',
    );
    assert.equal(parsePkgSignature(other).teamId, 'FAKETEAM01');
  });
});

describe('macOS processes', function () {
  it('reads the executable from lsof output', function () {
    // Stand-in for an IDE whose `ps` name is just "arm64/GameMaker"
    const output = [
      'p99999',
      'ftxt',
      `n${fakeIdeApp}/Contents/MacOS/arm64/GameMaker`,
      'ftxt',
      'n/usr/lib/dyld',
      '',
    ].join('\n');
    assert.equal(
      parseLsofExecutable(output),
      `${fakeIdeApp}/Contents/MacOS/arm64/GameMaker`,
    );
    assert.equal(parseLsofExecutable(''), undefined);
  });
});

describe('macOS game Runner', function () {
  const fakeOutputDir = '/fake-root/home/gamemakerstudio2';
  const vmRunner = `${fakeRuntime}/mac/YoYo Runner.app/Contents/MacOS/Mac_Runner`;
  const yycApp = (name: string) =>
    `${fakeOutputDir}/GM_MAC/${name}/${name}.app/Contents/MacOS/${name}`;

  it('recognizes VM Runner executables', function () {
    assert.ok(isMacVmRunnerExecutable(vmRunner));
    assert.ok(
      !isMacVmRunnerExecutable(`${fakeRuntime}/bin/igor/osx/arm64/Igor`),
    );
    assert.ok(
      !isMacVmRunnerExecutable(`${fakeIdeApp}/Contents/MacOS/GameMaker`),
    );
    // The YoYo Runner.app that YYC staging dirs can hold isn't the runtime's
    assert.ok(
      !isMacVmRunnerExecutable(
        `${fakeOutputDir}/GM_MAC/FakeGame/YoYo Runner.app/Contents/MacOS/Mac_Runner`,
      ),
    );
  });

  it("recognizes a project's YYC build executables", function () {
    assert.ok(isMacYycExecutable(yycApp('FakeGame'), 'FakeGame'));
    assert.ok(!isMacYycExecutable(yycApp('OtherGame'), 'FakeGame'));
    assert.ok(!isMacYycExecutable(yycApp('FakeGame2'), 'FakeGame'));
    // Regex characters in project names are literal
    assert.ok(isMacYycExecutable(yycApp('Fake.Game (1)'), 'Fake.Game (1)'));
    assert.ok(!isMacYycExecutable(yycApp('FakeXGame (1)'), 'Fake.Game (1)'));
  });

  it("matches only the project's games", function () {
    const project = {
      name: 'FakeGame',
      igorOutDir: '/fake-root/igor/fake-a/out',
    };
    const runner = (executable: string, args: string) => ({
      pid: 99999,
      executable,
      command: `${executable} ${args}`,
    });
    assert.ok(
      isProjectMacRunner(
        runner(vmRunner, `-game ${project.igorOutDir}/game.ios`),
        project,
      ),
    );
    assert.ok(
      !isProjectMacRunner(
        runner(vmRunner, '-game /fake-root/igor/fake-b/out/game.ios'),
        project,
      ),
    );
    assert.ok(
      isProjectMacRunner(
        runner(
          yycApp('FakeGame'),
          '-debugoutput /fake-root/debug.log -runTest',
        ),
        project,
      ),
    );
    assert.ok(
      !isProjectMacRunner(runner(yycApp('OtherGame'), '-runTest'), project),
    );
  });

  it(
    "stops only the project's own games",
    { skip: process.platform !== 'darwin' && 'Needs macOS' },
    async function () {
      const root = await tmpDir();
      const options = testOptions(root, undefined, { os: 'mac' });
      const opts = resolveOptions(options);
      // Stand-in games: node, via symlinks at the real executables' paths,
      // kept alive. VM Runners get a `-game <out dir>/game.ios` argument
      // like Igor's; YYC builds are recognized by their path.
      const fakeExe = async (...parts: string[]) => {
        const exe = path.join(root, ...parts);
        await mkdir(path.dirname(exe), { recursive: true });
        await symlink(process.execPath, exe);
        return exe;
      };
      const vmExe = await fakeExe(
        'runtime',
        'mac',
        'YoYo Runner.app',
        'Contents',
        'MacOS',
        'Mac_Runner',
      );
      const yycExe = (name: string) =>
        fakeExe(
          'gamemakerstudio2',
          'GM_MAC',
          name,
          `${name}.app`,
          'Contents',
          'MacOS',
          name,
        );
      const start = (exe: string, args: string[] = []) => {
        const child = spawn(
          exe,
          ['-e', 'setTimeout(() => {}, 60_000)', '--', ...args],
          { stdio: 'ignore' },
        );
        const exited = new Promise((r) => child.once('exit', r));
        return { child, exited };
      };
      const startVm = (project: string) =>
        start(vmExe, [
          '-game',
          path.join(
            opts.igorCacheDir,
            igorCacheKey(project, opts),
            'out',
            'game.ios',
          ),
        ]);
      const projectA = path.join(root, 'a', 'GameA.yyp');
      const games = {
        aVm: startVm(projectA),
        aYyc: start(await yycExe('GameA')),
        bVm: startVm(path.join(root, 'b', 'GameB.yyp')),
        bYyc: start(await yycExe('GameB')),
      };
      try {
        await new Promise((r) => setTimeout(r, 500));
        const stopped = await stopIgorRunner(projectA, options);
        assert.deepEqual(
          [...stopped].sort(),
          [games.aVm.child.pid, games.aYyc.child.pid].sort(),
        );
        await Promise.all([games.aVm.exited, games.aYyc.exited]);
        assert.equal(
          games.bVm.child.exitCode,
          null,
          "Another project's VM game was stopped",
        );
        assert.equal(
          games.bYyc.child.exitCode,
          null,
          "Another project's YYC game was stopped",
        );
      } finally {
        for (const game of Object.values(games)) game.child.kill();
      }
    },
  );
});
