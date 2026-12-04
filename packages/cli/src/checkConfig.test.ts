import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { copySampleProject, stitch } from './test.lib.ts';

describe("stitch check, with the project's settings", function () {
  let dir: string;
  let original: string;
  const configFile = () => path.join(dir, 'stitch.config.json');
  const setConfig = (diagnostics: object) =>
    fs.writeFile(
      configFile(),
      JSON.stringify({ ...JSON.parse(original), diagnostics }),
    );
  const codes = async (...args: string[]) => {
    const run = await stitch(dir, 'check', '--json', ...args);
    assert.ok(run.code === 0 || run.code === 1, run.stderr);
    return (JSON.parse(run.stdout) as { file: string; code: string }[]).map(
      (r) => `${r.file} ${r.code}`,
    );
  };

  before(async function () {
    dir = await copySampleProject();
    original = await fs.readFile(configFile(), 'utf8');
  });

  it('applies diagnostic settings from stitch.config.json', async function () {
    const all = await codes();
    assert.ok(all.some((c) => c.startsWith('scripts/')));
    assert.ok(!all.some((c) => c.endsWith(' missing-docs')));

    await setConfig({ suppressGroups: ['Scripts'], missingDocs: 'warning' });
    const configured = await codes();
    assert.ok(!configured.some((c) => c.startsWith('scripts/')));
    assert.ok(configured.some((c) => c.endsWith(' missing-docs')));

    // --rule overrides levels from the config
    const overridden = await codes('--rule', 'missing-docs=off');
    assert.ok(!overridden.some((c) => c.endsWith(' missing-docs')));
  });

  it('auto-declares globals with prefixes from stitch.config.json', async function () {
    const file = path.join(dir, 'scripts/Recovery/Recovery.gml');
    await fs.writeFile(file, 'var x = zz_from_extension;\n');
    await setConfig({});
    const undeclared = (await codes('Recovery')).filter((c) =>
      c.endsWith(' undeclared-global'),
    );
    assert.equal(undeclared.length, 1, 'Reported without a prefix');
    await setConfig({ autoDeclaredGlobalsPrefixes: ['zz_'] });
    assert.deepEqual(
      (await codes('Recovery')).filter((c) => c.endsWith(' undeclared-global')),
      [],
    );
  });
});
