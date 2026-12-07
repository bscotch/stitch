import { GameMakerProject } from '@bscotch/gamemaker-project';
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { IgorLocationResolver } from './locations.ts';

/** The parser's sample project (only read, so it isn't copied) */
const sampleProject = fileURLToPath(
  new URL('../../../../parser/samples/project/project.yyp', import.meta.url),
);

describe('Finding the code in Igor output', function () {
  let resolver: IgorLocationResolver;

  before(async function () {
    const project = await GameMakerProject.open(sampleProject);
    resolver = new IgorLocationResolver(project);
  });

  it('finds object events', async function () {
    assert.deepEqual(
      await resolver.resolve({
        frame: 'gml_Object_o_child1_Create_0',
        line: 1,
      }),
      { file: 'objects/o_child1/Create_0.gml', line: 1 },
    );
    // (Objects whose names contain `_` followed by event-like names)
    assert.deepEqual(
      await resolver.resolve({ frame: 'gml_Object_o_child1_child_Create_0' }),
      { file: 'objects/o_child1_child/Create_0.gml', line: undefined },
    );
  });

  it('finds global functions, methods and script code', async function () {
    const script1 = 'scripts/Script1/Script1.gml';
    assert.deepEqual(
      await resolver.resolve({ frame: 'gml_Script_global_function', line: 7 }),
      { file: script1, line: 7 },
    );
    assert.deepEqual(
      await resolver.resolve({
        frame: 'gml_Script_something_static@anon@600@GlobalConstructor@Script1',
        line: 25,
      }),
      { file: script1, line: 25 },
    );
    assert.deepEqual(
      await resolver.resolve({ frame: 'gml_GlobalScript_Script1', line: 2 }),
      { file: script1, line: 2 },
    );
  });

  it('corrects lines using the code in the log', async function () {
    assert.deepEqual(
      await resolver.resolve({
        frame: 'gml_Script_global_function',
        line: 12,
        source: 'global.GLOBAL_FUNCTION_VAR = true;',
      }),
      { file: 'scripts/Script1/Script1.gml', line: 7 },
    );
  });

  it("describes what it can't find by its name", async function () {
    assert.equal(
      await resolver.resolve({ frame: 'gml_Script_nope_nope', line: 3 }),
      undefined,
    );
    assert.equal(
      await resolver.describe({ frame: 'gml_Script_nope_nope', line: 3 }),
      'gml_Script_nope_nope (line 3)',
    );
    assert.equal(
      await resolver.describe({
        frame: 'gml_Object_o_parent_Create_0',
        line: 1,
      }),
      'objects/o_parent/Create_0.gml:1',
    );
  });
});
