import { pathy } from '@bscotch/pathy';
import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { stitchConfigSchema } from './schema.ts';

void test('can parse an empty config', async () => {
  await pathy('samples/empty.stitch.config.json')
    .withValidator(stitchConfigSchema)
    .read();
});

void test('can parse an partial config', async () => {
  await pathy('samples/partial.stitch.config.json')
    .withValidator(stitchConfigSchema)
    .read();
});

void test('can parse a full config', async () => {
  const config = await pathy('samples/stitch.config.json').read();
  stitchConfigSchema.parse(config);
});

void test('validates diagnostic settings', () => {
  const config = stitchConfigSchema.parse({
    diagnostics: {
      suppressGroups: ['Libraries/Vendor'],
      autoDeclaredGlobalsPrefixes: ['GM_'],
      deprecated: 'warning',
    },
  });
  assert.deepEqual(config.diagnostics?.suppressGroups, ['Libraries/Vendor']);
  assert.equal(config.diagnostics?.deprecated, 'warning');
  assert.throws(() =>
    stitchConfigSchema.parse({ diagnostics: { deprecated: 'loud' } }),
  );
});

void test('an empty config gets every default', () => {
  const config = stitchConfigSchema.parse({});
  assert.deepEqual(config.diagnostics, {
    suppressGroups: [],
    autoDeclaredGlobalsPrefixes: [],
    missingDocs: 'off',
    mixedOperators: 'off',
    argumentEvaluationOrder: 'off',
    argumentTypes: 'warning',
    deprecated: 'hint',
  });
  assert.equal(config.format.preset, 'bscotch');
  assert.equal(config.completion.ignoredPrefix, null);
  assert.equal(config.completion.ranking.nearbyLines, 15);
  assert.equal(config.workspaceSymbols.maxResults, 30);
  assert.equal(config.analysisDelay, 50);
  assert.deepEqual(config.run, { compiler: 'vm', config: null });
  assert.equal(config.launcher.igorCacheMaxAgeDays, 14);
  assert.equal(config.launcher.ideCacheDir, undefined);
  assert.deepEqual(config.gameMaker.gmlSpecPaths, []);
  assert.equal(config.gameMaker.suppressUpdatePrompt, true);
  assert.equal(config.projects.includePrefabs, false);
  assert.equal(config.groups.autoAssign, true);
  assert.equal(config.sprites.cleanOnSpineSpriteChange, false);
  assert.equal(config.runtimeVersion, undefined);
});

void test('nothing is required in a config file', () => {
  const jsonSchema = z.toJSONSchema(stitchConfigSchema, {
    target: 'draft-7',
    io: 'input',
    unrepresentable: 'any',
  });
  const required: string[] = [];
  JSON.stringify(jsonSchema, (key, value: unknown) => {
    if (key === 'required') required.push(...(value as string[]));
    return value;
  });
  // The only required property is the pattern of a console line style rule
  assert.deepEqual(required, ['pattern']);
});
