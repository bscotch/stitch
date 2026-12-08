/**
 * Struct, constructor and scope semantics from the GameMaker manual, and
 * fixes for reported issues.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileDiagnostics, type DiagnosticOptions } from './diagnostics.ts';
import { analyzeFiles } from './test.lib.ts';

const codes = (
  p: Awaited<ReturnType<typeof analyzeFiles>>,
  file: string,
  options: DiagnosticOptions = {},
) => fileDiagnostics(p.analyzer, file, options).map((d) => d.code);

describe('Semantics', function () {
  describe('constructors', function () {
    it('evaluates parent arguments and parameter defaults in the function', async function () {
      const p = await analyzeFiles({
        'scripts/A': [
          'function parent(value = 10) constructor { v = value; }',
          'function child(value = 20) : parent(value) constructor {}',
          'var c = new child();',
        ].join('\n'),
        'objects/o_x/Create_0': 'make = function(_x = x) { return _x; };',
      });
      assert.equal(p.symbolAt('scripts/A', 'parent(value)')?.parameter, true);
      assert.equal(
        p.defAt('scripts/A', 'parent(value)'),
        p.declaration('scripts/A', 'value = 20'),
      );
      // A default using the function's `self`
      assert.equal(p.symbolAt('objects/o_x/Create_0', '= x')?.native, 'Base');
      assert.deepEqual(codes(p, 'scripts/A'), []);
    });

    it('requires `new` for constructors, and only for constructors', async function () {
      const p = await analyzeFiles({
        'scripts/A':
          'function Thing() constructor {}\nfunction plain() {}\nvar a = Thing();\nvar b = new plain();\nvar c = new Thing();',
      });
      assert.deepEqual(codes(p, 'scripts/A'), [
        'invalid-operation',
        'invalid-operation',
      ]);
    });

    it('gives access to static variables through the constructor (#284)', async function () {
      const p = await analyzeFiles({
        'scripts/A': [
          'function Thing() constructor {',
          '  static count = 0;',
          '  static make = function(n) { return n; };',
          '  instance_value = 1;',
          '}',
          'var c = Thing.count;',
          'Thing.make(1);',
          'var s = static_get(Thing).count;',
          'Thing.',
        ].join('\n'),
      });
      const def = p.declaration('scripts/A', 'count = 0');
      assert.equal(p.defAt('scripts/A', 'Thing.count'), def);
      assert.equal(p.defAt('scripts/A', ').count'), def);
      // Signature help for static methods (#200)
      const arg = p.queries.argumentAt(
        'scripts/A',
        p.at('scripts/A', 'make(1') + 5,
      );
      assert.equal(p.queries.parameterFor(arg!)?.name, 'n');
      // Completions after `Thing.`: statics only
      const text = p.analyzer.getFile('scripts/A')!.text;
      const names = p.queries
        .symbolsInScopeAt('scripts/A', text.length)
        .map((s) => s.name);
      assert.deepEqual(names.sort(), ['count', 'make']);
      assert.ok(!codes(p, 'scripts/A').includes('invalid-operation'));
    });
  });

  describe('functions', function () {
    it("keeps a regular function's statics in its static struct", async function () {
      const p = await analyzeFiles({
        'scripts/A':
          'function counter() {\n  static count = 0;\n  return count++;\n}\nvar total = counter.count;',
      });
      const def = p.declaration('scripts/A', 'count = 0');
      assert.equal(p.defAt('scripts/A', 'return count'), def);
      assert.equal(p.defAt('scripts/A', 'counter.count'), def);
      assert.ok(!codes(p, 'scripts/A').includes('invalid-operation'));
    });

    it("doesn't let nested functions see outer locals (no closures)", async function () {
      const p = await analyzeFiles({
        'scripts/A':
          'function outer() {\n  var secret = 1;\n  var f = function() { return secret; };\n}',
      });
      assert.equal(p.symbolAt('scripts/A', 'return secret')?.local, undefined);
    });
  });

  describe('scope', function () {
    it('keeps locals visible inside `with`, and gives locals precedence', async function () {
      const p = await analyzeFiles({
        'objects/o_enemy/Create_0': 'hp = 10;',
        'objects/o_player/Create_0':
          'var hp = 5;\nwith (o_enemy) {\n  self.hp -= hp;\n}',
      });
      const file = 'objects/o_player/Create_0';
      assert.equal(
        p.defAt(file, 'self.hp'),
        p.declaration('objects/o_enemy/Create_0', 'hp'),
      );
      assert.equal(p.defAt(file, '-= hp'), p.declaration(file, 'hp = 5'));
    });

    it('treats `other` in struct literals as the creating scope', async function () {
      const p = await analyzeFiles({
        'objects/o_x/Create_0': 'hp = 1;\nfriend = { their_hp: other.hp };',
      });
      assert.equal(
        p.defAt('objects/o_x/Create_0', 'other.hp'),
        p.declaration('objects/o_x/Create_0', 'hp'),
      );
    });

    it('finds built-ins that the spec misflags as global on other instances', async function () {
      // GameMaker's spec has `visible` and `path_index` as `Instance="false"`
      const p = await analyzeFiles({
        'objects/o_player/Create_0': 'hp = 1;',
        'objects/o_hand/Create_0':
          '/// @type {Asset.GMObject.o_player}\nplayer = noone;\nvisible = player.visible;\nvar p = player.path_index;',
      });
      const file = 'objects/o_hand/Create_0';
      assert.equal(p.symbolAt(file, 'player.visible')?.id, 'instance/visible');
      assert.equal(p.symbolAt(file, 'visible =')?.id, 'instance/visible');
      assert.equal(p.symbolAt(file, 'player.path_index')?.id, 'instance/path_index');
      assert.deepEqual(codes(p, file), []);
    });
  });

  describe('object variables from the object editor', function () {
    it('declares them, with types, for the object and its children', async function () {
      const p = await analyzeFiles(
        {
          'objects/o_base/Step_0': 'speed_bonus += 1;',
          'objects/o_child/Create_0':
            'event_inherited();\nspeed_bonus = 2;\nlabel = "x";',
        },
        {
          assets: [
            {
              name: 'o_base',
              kind: 'objects',
              variables: [
                {
                  name: 'speed_bonus',
                  varType: 0,
                  value: '1.5',
                  file: 'objects/o_base/o_base.yy',
                },
                { name: 'label', varType: 2, file: 'objects/o_base/o_base.yy' },
              ],
            },
            { name: 'o_child', kind: 'objects', parent: 'o_base' },
          ],
        },
      );
      const symbol = p.symbolAt('objects/o_base/Step_0', 'speed_bonus');
      assert.equal(symbol?.def?.file, 'objects/o_base/o_base.yy');
      assert.equal(p.typeAt('objects/o_base/Step_0', 'speed_bonus'), 'Real');
      // Children use the same variable
      assert.equal(
        p.symbolAt('objects/o_child/Create_0', 'speed_bonus'),
        symbol,
      );
      assert.equal(p.typeAt('objects/o_child/Create_0', 'label'), 'String');
      assert.deepEqual(codes(p, 'objects/o_base/Step_0'), []);
    });

    /** A project whose `o_enemy` has one variable from the object editor */
    const withVariable = (
      variable: { name: string; varType: number; value?: string },
      code: Record<string, string>,
    ) =>
      analyzeFiles(
        { 'objects/obj_player/Create_0': 'hp = 10;', ...code },
        {
          assets: [
            { name: 'obj_player', kind: 'objects' },
            { name: 'spr_player', kind: 'sprites' },
            {
              name: 'o_enemy',
              kind: 'objects',
              variables: [{ ...variable, file: 'objects/o_enemy/o_enemy.yy' }],
            },
            { name: 'o_child', kind: 'objects', parent: 'o_enemy' },
          ],
        },
      );
    const step = 'objects/o_enemy/Step_0';

    it('types asset variables by their default (#312)', async function () {
      const p = await withVariable(
        { name: 'player', varType: 5, value: 'obj_player' },
        { [step]: 'player.x = 10;\nplayer.hp -= 1;' },
      );
      assert.equal(p.typeAt(step, 'player'), 'Asset.GMObject.obj_player');
      assert.equal(
        p.defAt(step, 'hp'),
        p.declaration('objects/obj_player/Create_0', 'hp'),
      );
      assert.deepEqual(codes(p, step), []);
    });

    it('allows dot access on assets of unknown kind', async function () {
      for (const value of ['noone', '', undefined, 'obj_deleted']) {
        const p = await withVariable(
          { name: 'player', varType: 5, value },
          { [step]: 'player.x = 10;' },
        );
        assert.equal(p.typeAt(step, 'player'), 'Asset');
        assert.deepEqual(codes(p, step), []);
      }
      const p = await withVariable(
        { name: 'icon', varType: 5, value: 'spr_player' },
        { [step]: 'icon.x = 10;' },
      );
      assert.equal(p.typeAt(step, 'icon'), 'Asset.GMSprite.spr_player');
      assert.deepEqual(codes(p, step), ['invalid-operation']);
    });

    it('includes the types of values assigned to asset variables', async function () {
      const p = await withVariable(
        { name: 'target', varType: 5, value: 'spr_player' },
        {
          'objects/o_enemy/Create_0': 'target = { value: 1 };',
          [step]: 'target.value += 1;',
        },
      );
      assert.equal(
        p.defAt(step, 'value'),
        p.declaration('objects/o_enemy/Create_0', 'value'),
      );
      assert.deepEqual(codes(p, step), []);
    });

    it('lets docs override the type and description (#312)', async function () {
      for (const varType of [0, 4, 5]) {
        for (const doc of [
          '/// @instancevar {Asset.GMobject.obj_player} player The player instance.\n',
          '/// @type {Asset.GMObject.obj_player} The player instance.\nplayer = noone;\n',
        ]) {
          for (const file of [
            'objects/o_enemy/Create_0',
            'objects/o_child/Create_0',
          ]) {
            const p = await withVariable(
              { name: 'player', varType, value: 'noone' },
              {
                [file]: `event_inherited();\n${doc}`,
                [step]: 'player.hp = 10;',
              },
            );
            assert.equal(p.typeAt(step, 'player'), 'Asset.GMObject.obj_player');
            assert.deepEqual(codes(p, step), []);
            const symbol = p.symbolAt(step, 'player');
            assert.equal(symbol?.def?.file, 'objects/o_enemy/o_enemy.yy');
            assert.equal(
              symbol?.description,
              'The player instance.\n\nDefined in the object editor (default: `noone`).',
            );
          }
        }
      }
    });

    it('restores the editor type when docs are removed', async function () {
      const create = 'objects/o_enemy/Create_0';
      const p = await withVariable(
        { name: 'player', varType: 2, value: 'x' },
        {
          [create]: '/// @instancevar {Real} player Documented.',
          [step]: 'player = player;',
        },
      );
      assert.equal(p.typeAt(step, 'player'), 'Real');
      p.update(create, '');
      assert.equal(p.typeAt(step, 'player'), 'String');
      assert.equal(
        p.symbolAt(step, 'player')?.description,
        'Defined in the object editor (default: `x`).',
      );
    });
  });

  describe('reported issues', function () {
    it('shows enum member values (#155)', async function () {
      const p = await analyzeFiles({
        'scripts/A':
          'enum Alarm { spawn, reload = 5, cooldown, neg = -2 }\nvar a = Alarm.cooldown;',
      });
      const hover = p.queries.hover(
        'scripts/A',
        p.at('scripts/A', 'cooldown;'),
      );
      assert.deepEqual(hover?.code, ['Enum.Alarm.cooldown = 6']);
      assert.equal(p.symbolAt('scripts/A', 'neg')?.value, -2);
    });

    it('suppresses diagnostics with @stitch-ignore comments (#259)', async function () {
      const p = await analyzeFiles({
        'scripts/A': [
          'function unused_a() {} // @stitch-ignore: unused-function',
          '// @stitch-ignore-next-line',
          'function unused_b() {}',
          'function unused_c() {} // @stitch-ignore: something-else',
        ].join('\n'),
      });
      assert.deepEqual(codes(p, 'scripts/A'), ['unused-function']);
    });

    it('optionally reports missing docs (#202)', async function () {
      const p = await analyzeFiles({
        'scripts/A':
          '/// Documented\nfunction a() {}\nfunction b() {}\nenum E { x }\na(); b();',
      });
      assert.deepEqual(codes(p, 'scripts/A'), []);
      assert.deepEqual(codes(p, 'scripts/A', { missingDocs: 'info' }), [
        'missing-docs',
        'missing-docs',
      ]);
    });

    it('reports uses of deprecated symbols', async function () {
      const p = await analyzeFiles({
        'scripts/A': [
          '/// @deprecated Use new_thing',
          'function old_thing() {}',
          'old_thing();',
          'var n = array_length_1d([]);',
        ].join('\n'),
      });
      const found = fileDiagnostics(p.analyzer, 'scripts/A').filter(
        (d) => d.code === 'deprecated',
      );
      assert.deepEqual(
        found.map((d) => [d.severity, d.message]),
        [
          ['hint', '`old_thing` is deprecated.'],
          ['hint', '`array_length_1d` is deprecated.'],
        ],
      );
      assert.deepEqual(
        codes(p, 'scripts/A', { deprecated: 'off' }).filter(
          (c) => c === 'deprecated',
        ),
        [],
      );
    });

    it('lets macros inherit the docs of the function they alias (#313)', async function () {
      const p = await analyzeFiles({
        'scripts/Lib': [
          '/// Publishes an event',
          'function publish(e) {}',
          'function undocumented() {}',
          '/// The protocol',
          'globalvar protocol;',
          'protocol = {',
          '  /// Sends a message',
          '  send: function(m) {},',
          '};',
        ].join('\n'),
        'scripts/A': [
          '#macro event_publish publish',
          '#macro event_send protocol.send',
          '#macro event_undocumented undocumented',
          'event_publish(1); event_send(1); event_undocumented();',
        ].join('\n'),
      });
      const missing = fileDiagnostics(p.analyzer, 'scripts/A', {
        missingDocs: 'info',
      }).filter((d) => d.code === 'missing-docs');
      assert.deepEqual(
        missing.map((d) => d.message),
        ['`event_undocumented` has no documentation.'],
      );
    });

    it('checks argument types (#91)', async function () {
      const p = await analyzeFiles({
        'scripts/A': [
          '/// @param {Real} n',
          'function f(n) {}',
          'f("text");',
          'f(1);',
          'var maybe = undefined;',
          'maybe = "s";',
          'f(maybe);',
          'f(Color.red);',
          'enum Color { red }',
        ].join('\n'),
      });
      assert.deepEqual(codes(p, 'scripts/A'), ['argument-type']);
      assert.deepEqual(codes(p, 'scripts/A', { argumentTypes: 'off' }), []);
    });

    it('knows built-in audio effect enums and structs (#300)', async function () {
      const p = await analyzeFiles({
        'scripts/A': [
          'var fx = audio_effect_create(AudioEffectType.Reverb1, { size: 0.6 });',
          'var lfo = AudioLFOType.Sine;',
          'fx.bypass = true;',
        ].join('\n'),
      });
      assert.equal(p.symbolAt('scripts/A', 'AudioEffectType')?.native, 'Base');
      assert.equal(p.symbolAt('scripts/A', 'AudioLFOType')?.kind, 'enum');
      assert.equal(p.typeAt('scripts/A', 'var fx'), 'Struct.AudioEffect');
      assert.deepEqual(codes(p, 'scripts/A'), []);
    });
  });

  describe('generics', function () {
    it('infers return types from template parameters', async function () {
      const p = await analyzeFiles({
        'scripts/A': [
          '/// @template T',
          '/// @param {T} value',
          '/// @returns {T}',
          'function identity(value) { return value; }',
          'var str = identity("hello");',
          'var num = identity(42);',
        ].join('\n'),
      });
      assert.equal(p.typeAt('scripts/A', 'var str'), 'String');
      assert.equal(p.typeAt('scripts/A', 'var num'), 'Real');
    });

    it('applies utility types to template parameters', async function () {
      const p = await analyzeFiles(
        {
          'scripts/A': [
            '/// @template {Asset.GMObject} T',
            '/// @param {T} obj',
            '/// @returns {InstanceType<T>}',
            'function make(obj) { return undefined; }',
            '/// @template {Id.Instance} T',
            '/// @param {T} inst',
            '/// @returns {ObjectType<T>}',
            'function object_of(inst) { return undefined; }',
            'var inst = make(o_thing);',
            'var obj = object_of(inst);',
          ].join('\n'),
        },
        { assets: [{ name: 'o_thing', kind: 'objects' }] },
      );
      assert.equal(p.typeAt('scripts/A', 'var inst'), 'Id.Instance.o_thing');
      assert.equal(p.typeAt('scripts/A', 'var obj'), 'Asset.GMObject.o_thing');
    });
  });
});
