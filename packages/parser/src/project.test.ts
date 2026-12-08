import { GameMakerProject } from '@bscotch/gamemaker-project';
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileDiagnostics } from './diagnostics.ts';
import { analyzeProject, listCodeDependencies } from './project.ts';
import { GmlQueries } from './queries.ts';

const sampleProject = path.resolve(
  import.meta.dirname,
  '../samples/project',
);

describe('listCodeDependencies', function () {
  it('lists references to other assets and their globals', async function () {
    const project = await GameMakerProject.open(sampleProject);
    const analyzer = await analyzeProject(project);
    const deps = listCodeDependencies(project, analyzer);
    // Script1 refers to the o_parent object by name
    assert.ok(
      deps.some(
        (d) =>
          d.requiredBy.name === 'Script1' &&
          d.requirement.name === 'o_parent' &&
          d.relationship === 'code',
      ),
    );
    // No asset depends on itself, and there are no duplicates
    assert.ok(deps.every((d) => d.requiredBy.name !== d.requirement.name));
    const keys = deps.map(
      (d) => `${d.requiredBy.name}/${d.requirement.name}/${d.symbol}`,
    );
    assert.equal(new Set(keys).size, keys.length);
  });
});

describe('analyzeProject', function () {
  it('declares extension members, including hidden ones', async function () {
    const project = await GameMakerProject.open(sampleProject);
    const analyzer = await analyzeProject(project);
    const fileId = 'scripts/Script1/Script1.gml';
    const original = analyzer.getFile(fileId)!;
    const text = [
      original.text,
      'var visible = ext_visible_function(1);',
      'var hidden = ext_hidden_function("a");',
      'var constant = EXT_HIDDEN_CONSTANT;',
    ].join('\n');
    analyzer.setFile(original.file, text);
    analyzer.analyze();

    const messages = fileDiagnostics(analyzer, fileId).map((d) => d.message);
    for (const name of [
      'ext_visible_function',
      'ext_hidden_function',
      'EXT_HIDDEN_CONSTANT',
    ]) {
      assert.ok(
        !messages.some((m) => m.includes(name)),
        `${name} should be declared`,
      );
    }

    const queries = new GmlQueries(analyzer);
    const symbolAt = (needle: string) =>
      queries.symbolOf(queries.referenceAt(fileId, text.indexOf(needle) + 1));
    const visible = symbolAt('ext_visible_function');
    assert.equal(visible?.kind, 'function');
    assert.ok(!visible?.hidden);
    const hidden = symbolAt('ext_hidden_function');
    assert.equal(hidden?.kind, 'function');
    assert.equal(hidden?.hidden, true);
    assert.deepEqual(
      queries.hover(fileId, text.indexOf('ext_hidden_function') + 1)?.code,
      ['function ext_hidden_function(argument0: String): String'],
    );
    const constant = symbolAt('EXT_HIDDEN_CONSTANT');
    assert.equal(constant?.kind, 'macro');
    assert.equal(constant?.hidden, true);
  });
});
