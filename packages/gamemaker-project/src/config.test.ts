import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { openSandbox } from './test.lib.ts';

describe('Stitch config', function () {
  it('combines the config files and overrides', async function () {
    const project = await openSandbox();
    const shared = path.join(project.dir, 'stitch.config.json');
    const local = path.join(project.dir, 'stitch.config.local.json');
    await fs.writeFile(
      shared,
      JSON.stringify({ run: { compiler: 'yyc', config: 'Shared' } }),
    );
    await fs.writeFile(local, JSON.stringify({ run: { config: 'Local' } }));
    await project.reconcile([shared, local]);
    assert.deepEqual(project.config.run, { compiler: 'yyc', config: 'Local' });

    // Overrides apply right away, without waiting for the files to be re-read
    const changes: unknown[] = [];
    project.on('configChanged', (config) => changes.push(config.run.config));
    const reread = project.setConfigOverrides({ run: { config: 'Override' } });
    assert.equal(project.config.run.config, 'Override');
    assert.equal(project.config.run.compiler, 'yyc');
    assert.deepEqual(changes, ['Override']);

    // Setting them also picks up changes to the files
    await fs.writeFile(shared, JSON.stringify({ run: { compiler: 'vm' } }));
    await reread;
    assert.equal(project.config.run.compiler, 'vm');
    await project.setConfigOverrides({});
    assert.equal(project.config.run.config, 'Local');
  });
});
