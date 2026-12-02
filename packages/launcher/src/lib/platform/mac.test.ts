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
  isMacRunnerExecutable,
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
  it('recognizes Runner executables', function () {
    assert.ok(
      isMacRunnerExecutable(
        `${fakeRuntime}/mac/YoYo Runner.app/Contents/MacOS/Mac_Runner`,
      ),
    );
    assert.ok(!isMacRunnerExecutable(`${fakeRuntime}/bin/igor/osx/arm64/Igor`));
    assert.ok(!isMacRunnerExecutable(`${fakeIdeApp}/Contents/MacOS/GameMaker`));
  });

  it(
    "stops only the project's own Runner",
    { skip: process.platform !== 'darwin' && 'Needs macOS' },
    async function () {
      const root = await tmpDir();
      const options = testOptions(root, undefined, { os: 'mac' });
      const opts = resolveOptions(options);
      // A stand-in Runner: node, via a symlink at the Runner's path, kept
      // alive and given a `-game <out dir>/game.ios` argument like Igor's.
      const macOsDir = path.join(
        root,
        'runtime',
        'mac',
        'YoYo Runner.app',
        'Contents',
        'MacOS',
      );
      await mkdir(macOsDir, { recursive: true });
      const runnerExe = path.join(macOsDir, 'Mac_Runner');
      await symlink(process.execPath, runnerExe);
      const startRunner = (project: string) => {
        const out = path.join(
          opts.igorCacheDir,
          igorCacheKey(project, opts),
          'out',
        );
        const child = spawn(
          runnerExe,
          [
            '-e',
            'setTimeout(() => {}, 60_000)',
            '--',
            '-game',
            path.join(out, 'game.ios'),
          ],
          { stdio: 'ignore' },
        );
        const exited = new Promise((r) => child.once('exit', r));
        return { child, exited };
      };
      const projectA = path.join(root, 'a', 'a.yyp');
      const a = startRunner(projectA);
      const b = startRunner(path.join(root, 'b', 'b.yyp'));
      try {
        await new Promise((r) => setTimeout(r, 500));
        const stopped = await stopIgorRunner(projectA, options);
        assert.deepEqual(stopped, [a.child.pid]);
        await a.exited;
        assert.equal(
          b.child.exitCode,
          null,
          "Another project's Runner was stopped",
        );
      } finally {
        a.child.kill();
        b.child.kill();
      }
    },
  );
});
