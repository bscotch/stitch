import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseLogReference, splitAssetName } from '../../src/runnerLinks.mts';

describe('log references', () => {
  // (From actual stack traces)
  const samples: [text: string, kind: string | undefined, name: string][] = [
    ['o_init', undefined, 'o_init'],
    ['gml_Object_o_init_Create_0', 'Object', 'o_init_Create_0'],
    ['gml_Object_o_a_Collision_o_b', 'Object', 'o_a_Collision_o_b'],
    ['gml_Script_Parent_Thing', 'Script', 'Parent_Thing'],
    ['gml_Script_ev_fn@gml_Object_o_a_Create_0', 'Object', 'o_a_Create_0'],
    ['gml_Script_anon@28@gml_Object_o_a_Other_10', 'Object', 'o_a_Other_10'],
    [
      'gml_Script_anon_gml_Object_obj_gmlive_Create_0_1166_gml_Object_obj_gmlive_Create_0',
      'Object',
      'obj_gmlive_Create_0',
    ],
    ['gml_Room_rm_a_Create', 'Room', 'rm_a_Create'],
  ];
  for (const [text, kind, name] of samples) {
    it(`parses ${text}`, () => {
      const ref = parseLogReference(text);
      assert.deepEqual([ref.kind, ref.name], [kind, name]);
      assert.equal(ref.isScriptAsset, false);
    });
  }

  for (const text of [
    'gml_GlobalScript_scr_traces',
    'gml_Script_anon@1131@scr_traces',
    'gml_Script_inner_named@outer_fn@scr_traces',
    'gml_Script_st_method@anon@953@Child_Thing@scr_traces',
    'gml_Script_anon@772@___struct___1@___struct___0@Parent_Thing@scr_traces',
  ]) {
    it(`parses ${text}`, () => {
      const ref = parseLogReference(text);
      assert.equal(ref.name, 'scr_traces');
      assert.equal(ref.isScriptAsset, true);
    });
  }

  it('splits names, longest first', () => {
    assert.deepEqual(
      [...splitAssetName('o_a_Create_0')],
      [
        ['o_a_Create_0', ''],
        ['o_a_Create', '0'],
        ['o_a', 'Create_0'],
        ['o', 'a_Create_0'],
      ],
    );
  });
});
