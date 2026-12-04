import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { put, sandboxedOs, testOptions, tmpDir } from '../test/helpers.ts';
import { findGmlSpecs, findSpecFiles } from './gmlSpecs.ts';
import { getPlatformLayer } from './platform/index.ts';
import { resolveOptions } from './options.ts';
import { computeGameMakerDirs } from './paths.ts';

const os = sandboxedOs();

async function fakeRuntimeWithSpecs(runtimesDir: string, version: string) {
  const dir = path.join(runtimesDir, `runtime-${version}`);
  await put(getPlatformLayer(os).igorCandidates(dir, 'x64')[0], 'exe');
  await put(path.join(dir, 'receipt.json'), {});
  await put(path.join(dir, 'GmlSpec.xml'), '<spec/>');
  await put(path.join(dir, 'base', 'extensions', 'a', 'GmlSpec.xml'), '<a/>');
  return dir;
}

describe('GmlSpec discovery', function () {
  it('finds spec files a few levels deep, in a stable order', async function () {
    const root = await tmpDir();
    await put(path.join(root, 'b', 'GmlSpec.xml'));
    await put(path.join(root, 'a', 'gmlspec.xml'));
    await put(path.join(root, '1', '2', '3', '4', 'GmlSpec.xml'));
    assert.deepEqual(await findSpecFiles(root), [
      path.join(root, 'a', 'gmlspec.xml'),
      path.join(root, 'b', 'GmlSpec.xml'),
    ]);
  });

  it('prefers configured spec files and runtime folders', async function () {
    const root = await tmpDir();
    const options = { ...testOptions(root, undefined), os };
    const project = path.join(root, 'project');
    await put(path.join(project, 'specs', 'GmlSpec.xml'));
    const runtimes = path.join(root, 'runtimes');
    await put(path.join(runtimes, 'runtime-1.2.3.4', 'GmlSpec.xml'));
    await put(path.join(runtimes, 'runtime-9.9.9.9', 'GmlSpec.xml'));

    // A file, relative to the project
    assert.deepEqual(
      await findGmlSpecs(
        { projectDir: project, searchPaths: ['specs/GmlSpec.xml'] },
        options,
      ),
      {
        specs: [path.join(project, 'specs', 'GmlSpec.xml')],
        source: 'searchPaths',
        runtimeVersion: undefined,
      },
    );

    // A folder of runtimes: the project's runtime is used
    const found = await findGmlSpecs(
      { runtimeVersion: '1.2.3.4', searchPaths: [runtimes] },
      options,
    );
    assert.deepEqual(found.specs, [
      path.join(runtimes, 'runtime-1.2.3.4', 'GmlSpec.xml'),
    ]);
  });

  it("finds the installed runtime's specs", async function () {
    const root = await tmpDir();
    const options = { ...testOptions(root, undefined), os };
    const dirs = computeGameMakerDirs(
      'GameMakerStudio2-Beta',
      resolveOptions(options),
    );
    const runtimeDir = await fakeRuntimeWithSpecs(
      dirs.runtimes,
      '2026.100.0.1133',
    );

    const found = await findGmlSpecs(
      { runtimeVersion: '2026.100.0.1133' },
      options,
    );
    assert.equal(found.source, 'runtime');
    assert.deepEqual(found.specs, [
      path.join(runtimeDir, 'base', 'extensions', 'a', 'GmlSpec.xml'),
      path.join(runtimeDir, 'GmlSpec.xml'),
    ]);

    assert.deepEqual(
      await findGmlSpecs({ runtimeVersion: '2026.100.0.9999' }, options),
      { specs: [], source: 'none', runtimeVersion: '2026.100.0.9999' },
    );
    assert.deepEqual(await findGmlSpecs({}, options), {
      specs: [],
      source: 'none',
    });
  });
});
