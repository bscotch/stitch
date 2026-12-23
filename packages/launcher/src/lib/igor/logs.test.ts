import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { samplesDir } from '../../test/helpers.ts';
import {
  IgorOutputParser,
  LineSplitter,
  parseIgorOutput,
  parseLogReference,
  splitAssetName,
} from './logs.ts';

const sample = (name: string) =>
  readFile(path.join(samplesDir, 'igor-output', name), 'utf8');

describe('LineSplitter', () => {
  const push = (splitter: LineSplitter, text: string) =>
    splitter.push(Buffer.from(text));

  it('splits lines, without the empty ones', () => {
    const splitter = new LineSplitter();
    assert.deepEqual(push(splitter, 'a\r\nb\n\n\r\nc\n'), ['a', 'b', 'c']);
    assert.deepEqual(splitter.end(), []);
  });

  it('keeps empty lines if asked to', () => {
    const splitter = new LineSplitter({ keepEmpty: true });
    assert.deepEqual(push(splitter, 'a\r\n\nb\n'), ['a', '', 'b']);
  });

  it('removes NUL characters', () => {
    const splitter = new LineSplitter();
    assert.deepEqual(push(splitter, '\0\na\0b\n'), ['ab']);
  });

  it('joins lines split across chunks', () => {
    const splitter = new LineSplitter();
    assert.deepEqual(push(splitter, 'a\nb'), ['a']);
    assert.deepEqual(push(splitter, 'c'), []);
    assert.deepEqual(push(splitter, 'd\r'), []);
    assert.deepEqual(push(splitter, '\ne'), ['bcd']);
    assert.deepEqual(splitter.end(), ['e']);
  });

  it('joins characters split across chunks', () => {
    const splitter = new LineSplitter();
    const data = Buffer.from('é🚀\n');
    const lines = [...data].flatMap((byte) =>
      splitter.push(Buffer.from([byte])),
    );
    assert.deepEqual(lines, ['é🚀']);
  });

  it('takes strings', () => {
    const splitter = new LineSplitter();
    assert.deepEqual(splitter.push('a\nb'), ['a']);
    assert.deepEqual(splitter.end(), ['b']);
  });
});

describe('Log references', () => {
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

  it('keeps the names of inner functions', () => {
    assert.equal(
      parseLogReference('gml_Script_explode@anon@92@Thing@scr_lib').inner,
      'explode',
    );
    assert.equal(
      parseLogReference('gml_Script_anon@38@gml_Object_o_init_Create_0').inner,
      undefined,
    );
  });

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

describe('Failed hooks', () => {
  for (const name of ['hook-error.log', 'hook-error-verbose.log']) {
    it(`finds them, with their output (${name})`, async () => {
      const output = parseIgorOutput(await sample(name));
      // (Igor doesn't keep the order of a hook's stdout and stderr)
      for (const error of output.hookErrors) error.output.sort();
      assert.deepEqual(output.hookErrors, [
        {
          hook: 'pre_build_step',
          script: '/home/user/my game/pre_build_step.sh',
          exitCode: 3,
          output: ['my hook says: bad data', 'stdout detail'],
        },
      ]);
      assert.deepEqual(output.compileErrors, []);
      assert.equal(output.gameExitCode, undefined);
    });
  }

  it('finds them on Windows, and for extensions', () => {
    const script = String.raw`C:\My Game\extensions\Foo\post_textures.bat`;
    const { hookErrors } = parseIgorOutput([
      `${script} exited with non-zero status (-1)`,
    ]);
    assert.deepEqual(hookErrors, [
      { hook: 'post_textures', script, exitCode: -1, output: [] },
    ]);
  });

  it('only keeps the end of long output', () => {
    const lines = Array.from({ length: 100 }, (_, i) => `line ${i}`);
    const { hookErrors } = parseIgorOutput([
      ...lines,
      '/game/pre_run_step.sh exited with non-zero status (1)',
    ]);
    assert.deepEqual(hookErrors[0].output, lines.slice(-20));
  });

  it('ignores other failures', () => {
    const output = parseIgorOutput([
      '/bin/bash exited with non-zero status (2)',
      'Run_Start',
      '/game/game.AppImage exited with non-zero status (4)',
    ]);
    assert.deepEqual(output.hookErrors, []);
    assert.equal(output.gameExitCode, 4);
  });
});

describe('Igor output', () => {
  it('finds compile errors, with 1-based lines', async () => {
    const output = parseIgorOutput(await sample('compile-errors-script.log'));
    assert.equal(output.gameStarted, false);
    assert.equal(output.runtimeErrors.length, 0);
    assert.equal(output.compileErrors.length, 6);
    assert.deepEqual(output.compileErrors[0], {
      frame: 'gml_GlobalScript_scr_lib',
      line: 5,
      message: 'variable name expected',
    });

    const event = parseIgorOutput(await sample('compile-errors-event.log'));
    assert.deepEqual(
      event.compileErrors.map((e) => [e.frame, e.line, e.message]),
      [
        ['gml_Object_o_init_Step_0', 3, 'cannot redeclare a builtin variable'],
        ['gml_Object_o_init_Step_0', 3, 'unexpected symbol ";" in expression'],
        ['gml_Object_o_init_Step_0', 3, "got ';' expected ')'"],
      ],
    );
  });

  it('finds compile errors without locations', () => {
    const output = parseIgorOutput([
      'Permission Error : Unable to obtain permission to execute',
    ]);
    assert.deepEqual(output.compileErrors, [
      { message: 'Unable to obtain permission to execute' },
    ]);
  });

  it('finds exceptions Igor throws', () => {
    const output = parseIgorOutput([
      'Copying file /lib/x86_64-linux-gnu/libdbus-1.so.3 to AppDir/usr/lib/libdbus-1.so.3 ',
      'System.ArgumentException: Offset and length were out of bounds for the array or count is greater than the number of elements from index to the end of the source collection.',
      '   at System.Buffer.BlockCopy(Array src, Int32 srcOffset, Array dst, Int32 dstOffset, Int32 count)',
      'Igor complete.',
    ]);
    assert.deepEqual(output.igorErrors, [
      'System.ArgumentException: Offset and length were out of bounds for the array or count is greater than the number of elements from index to the end of the source collection.',
    ]);
    assert.deepEqual(output.compileErrors, []);
  });

  it("finds the game's exit code", async () => {
    const output = parseIgorOutput(await sample('run-clean.log'));
    assert.equal(output.gameStarted, true);
    assert.equal(output.gameExitCode, 3);
    assert.deepEqual(output.compileErrors, []);
    assert.deepEqual(output.runtimeErrors, []);
  });

  it('finds runtime errors and their stack traces', async () => {
    const output = parseIgorOutput(await sample('run-error-script.log'));
    assert.equal(output.gameExitCode, 1);
    assert.deepEqual(output.runtimeErrors, [
      {
        message: 'DoAdd :: Execution Error',
        event: 'Create Event',
        object: 'o_init',
        stack: [
          {
            frame: 'gml_Script_scr_crash',
            line: 7,
            source: 'return s + value; // line 7: string + real',
          },
          {
            frame: 'gml_Script_anon@38@gml_Object_o_init_Create_0',
            line: 6,
            source: 'return scr_crash(5);',
          },
          { frame: 'gml_Object_o_init_Create_0', line: 6, source: 'f();' },
        ],
      },
    ]);
  });

  it('finds uncaught exceptions', async () => {
    const output = parseIgorOutput(await sample('run-error-throw.log'));
    assert.deepEqual(output.runtimeErrors, [
      {
        message: 'Unable to find a handler for exception boom from Thing',
        event: 'Step Event0',
        object: 'o_init',
        stack: [
          {
            frame: 'gml_Script_explode@anon@92@Thing@scr_lib',
            line: 7,
            source: 'throw "boom from Thing";',
          },
          {
            frame: 'gml_Object_o_init_Step_0',
            line: 3,
            source: 't.explode();',
          },
        ],
      },
    ]);
  });

  it('reports runtime errors as they finish', async () => {
    const parser = new IgorOutputParser();
    const finished = (await sample('run-error-event.log'))
      .split('\n')
      .map((line) => parser.push(line))
      .filter(Boolean);
    assert.equal(finished.length, 1);
    assert.deepEqual(finished[0]!.stack, [
      {
        frame: 'gml_Object_o_init_Create_0',
        line: 6,
        source: 'var b = a + 1; // line 6',
      },
    ]);
    assert.equal(parser.end().runtimeErrors.length, 1);
  });

  it('handles older FATAL ERROR blocks', () => {
    const output = parseIgorOutput([
      'Run_Start',
      '___________________________________________',
      '############################################################################################',
      'FATAL ERROR in',
      'action number 1',
      'of Create Event',
      'for object o_a:',
      '',
      'Variable o_a.nope(100003, -2147483648) not set before reading it.',
      ' at gml_Object_o_a_Create_0 (line 2) - show_debug_message(nope);',
      '############################################################################################',
      'gml_Object_o_a_Create_0 (line 2)',
      '',
    ]);
    assert.equal(output.runtimeErrors.length, 1);
    assert.deepEqual(output.runtimeErrors[0].stack, [
      {
        frame: 'gml_Object_o_a_Create_0',
        line: 2,
        source: 'show_debug_message(nope);',
      },
    ]);
  });
});
