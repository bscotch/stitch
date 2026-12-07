import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  loadStitchConfig,
  mergeStitchConfigs,
  resolveStitchConfig,
  stitchConfigPaths,
} from './load.ts';
import type { StitchConfigInput } from './schema.ts';

describe('Stitch config layers', function () {
  it('locates the config files', function () {
    const paths = stitchConfigPaths({ projectDir: 'proj', userConfigDir: 'u' });
    assert.equal(paths.user, path.join('u', 'config.json'));
    assert.equal(paths.project, path.join('proj', 'stitch.config.json'));
    assert.equal(paths.local, path.join('proj', 'stitch.config.local.json'));

    const userOnly = stitchConfigPaths({ userConfigDir: 'u' });
    assert.equal(userOnly.project, undefined);
    assert.equal(userOnly.local, undefined);
  });

  it('merges objects and replaces everything else', function () {
    const low = {
      diagnostics: { suppressGroups: ['A', 'B'], deprecated: 'error' },
      textureGroupAssignments: { A: 'a' },
    } satisfies StitchConfigInput;
    const merged = mergeStitchConfigs(low, {
      diagnostics: { suppressGroups: ['C'], missingDocs: 'info' },
      textureGroupAssignments: { B: 'b' },
    });
    assert.deepEqual(merged, {
      diagnostics: {
        suppressGroups: ['C'],
        deprecated: 'error',
        missingDocs: 'info',
      },
      textureGroupAssignments: { A: 'a', B: 'b' },
    });
    // The inputs are left as they were
    assert.deepEqual(low.diagnostics.suppressGroups, ['A', 'B']);
    assert.deepEqual(low.textureGroupAssignments, { A: 'a' });
  });

  it('applies the defaults to anything not set', function () {
    const { config, issues } = resolveStitchConfig([]);
    assert.deepEqual(issues, []);
    assert.equal(config.diagnostics.argumentTypes, 'warning');
    assert.equal(config.completion.ranking.expectedType, 4);
    assert.equal(config.run.config, null);
    assert.equal(config.runtimeVersion, undefined);
  });

  it('gives later layers precedence', function () {
    const { config } = resolveStitchConfig([
      { source: 'user', value: { format: { preset: 'standard' } } },
      {
        source: 'project',
        value: { run: { compiler: 'yyc' }, analysisDelay: 10 },
      },
      { source: 'local', value: { analysisDelay: 20 } },
      { source: 'overrides', value: { run: { config: 'Dev' } } },
    ]);
    assert.equal(config.format.preset, 'standard');
    assert.deepEqual(config.run, { compiler: 'yyc', config: 'Dev' });
    assert.equal(config.analysisDelay, 20);
  });

  it('leaves out invalid layers, and reports them', function () {
    const { config, issues } = resolveStitchConfig([
      { source: 'user', value: { analysisDelay: 10 } },
      {
        source: 'project',
        value: { analysisDelay: 20, format: { preset: 'nope' } },
      },
      { source: 'local', value: 'not an object' },
    ]);
    assert.equal(config.analysisDelay, 10);
    assert.equal(config.format.preset, 'bscotch');
    assert.deepEqual(
      issues.map((i) => i.source),
      ['project', 'local'],
    );
    assert.match(issues[0].message, /preset/);
  });

  it('loads and combines the config files', async function () {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'stitch-config-'));
    try {
      const userConfigDir = path.join(dir, 'user');
      const projectDir = path.join(dir, 'project');
      await fs.mkdir(userConfigDir);
      await fs.mkdir(projectDir);
      const write = (file: string, content: object | string) =>
        fs.writeFile(
          file,
          typeof content === 'string' ? content : JSON.stringify(content),
        );
      const paths = stitchConfigPaths({ userConfigDir, projectDir });

      // No files at all
      let loaded = await loadStitchConfig({ userConfigDir, projectDir });
      assert.deepEqual(loaded.issues, []);
      assert.equal(loaded.config.run.compiler, 'vm');

      await write(paths.user, {
        run: { compiler: 'yyc' },
        launcher: { ideCacheDir: '/ides' },
      });
      await write(paths.project!, {
        runtimeVersion: '2024.8.1.218',
        diagnostics: { deprecated: 'warning' },
      });
      await write(paths.local!, { diagnostics: { deprecated: 'off' } });
      loaded = await loadStitchConfig({
        userConfigDir,
        projectDir,
        overrides: { run: { compiler: 'vm' } },
      });
      assert.deepEqual(loaded.issues, []);
      assert.equal(loaded.config.run.compiler, 'vm');
      assert.equal(loaded.config.launcher.ideCacheDir, '/ides');
      assert.equal(loaded.config.runtimeVersion, '2024.8.1.218');
      assert.equal(loaded.config.diagnostics.deprecated, 'off');

      // Without a project, only the user config applies
      loaded = await loadStitchConfig({ userConfigDir });
      assert.equal(loaded.config.run.compiler, 'yyc');
      assert.equal(loaded.config.runtimeVersion, undefined);

      // Invalid JSON is reported, and the other files still apply
      await write(paths.local!, '{ nope');
      loaded = await loadStitchConfig({ userConfigDir, projectDir });
      assert.deepEqual(
        loaded.issues.map((i) => i.source),
        [paths.local],
      );
      assert.equal(loaded.config.diagnostics.deprecated, 'warning');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
