import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeFiles } from './test.lib.ts';

const lib = [
  '/// Makes a point.',
  '/// @param {Real} x The x position',
  '/// @param {Real} [y]',
  'function Point(x, y = 0) constructor {',
  '  self.x = x;',
  '  self.y = y;',
  '}',
  '/// Adds things. See {@link Point}.',
  '/// @param {Struct.Point} p',
  '/// @returns {Real}',
  'function add(p) { return p.x + p.y; }',
].join('\n');
const use = 'var pt = new Point(1);\nvar sum = add(pt);\nvar list = [];';

describe('Queries', function () {
  it('describes symbols on hover', async function () {
    const p = await analyzeFiles({ 'scripts/Lib': lib, 'scripts/Use': use });
    const fn = p.queries.hover('scripts/Use', p.at('scripts/Use', 'add'));
    assert.deepEqual(fn?.code, ['function add(p: Struct.Point): Real']);
    assert.ok(fn?.text.includes('Adds things. See {@link Point}.'));

    const ctor = p.queries.hover('scripts/Use', p.at('scripts/Use', 'Point'));
    assert.deepEqual(ctor?.code, [
      'function Point(x: Real, y?: Real) constructor: Struct.Point',
    ]);
    assert.ok(
      ctor?.text.some((t) => t.includes('@param* `x` - The x position')),
    );

    const pt = p.queries.hover('scripts/Use', p.at('scripts/Use', 'pt'));
    assert.deepEqual(pt?.code, ['Struct.Point']);
    assert.ok(
      pt?.text.some((t) => t.includes('x: Real') && t.includes('y: Real')),
    );
  });

  it('finds functions by parameter and return types', async function () {
    const p = await analyzeFiles({ 'scripts/Lib': lib, 'scripts/Use': use });
    const names = (options: object) =>
      p.queries.findFunctions(options).map((s) => s.name);
    assert.deepEqual(names({ takes: ['Struct.Point'] }), ['add']);
    assert.deepEqual(names({ returns: 'Struct' }), ['Point']);
    assert.deepEqual(names({ takes: ['Real'], returns: 'Real' }), []);
    // Project functions only, unless asked
    assert.deepEqual(names({}), ['add', 'Point']);
    assert.ok(names({ includeNative: true, takes: ['Array'] }).length > 10);
  });

  it('gives function-valued macros the function docs (#313)', async function () {
    const p = await analyzeFiles({
      'scripts/Lib': lib,
      'scripts/Macros': [
        '#macro point_alias Point',
        '/// My own docs',
        '#macro add_alias add',
      ].join('\n'),
      'scripts/Use': 'var a = new point_alias(1);\nvar b = add_alias(a);',
    });
    const alias = p.queries.hover(
      'scripts/Use',
      p.at('scripts/Use', 'point_alias'),
    );
    assert.ok(alias?.text.includes('Makes a point.'));
    assert.ok(
      alias?.text.some((t) => t.includes('@param* `x` - The x position')),
    );

    const own = p.queries.hover(
      'scripts/Use',
      p.at('scripts/Use', 'add_alias'),
    );
    assert.equal(own?.text[0], 'My own docs');
  });

  it('finds definitions, type definitions and references', async function () {
    const p = await analyzeFiles({ 'scripts/Lib': lib, 'scripts/Use': use });
    const def = p.queries.definition('scripts/Use', p.at('scripts/Use', 'add'));
    assert.equal(def?.file, 'scripts/Lib');
    assert.equal(def?.start, p.at('scripts/Lib', 'add(p)'));

    const [typeDef] = p.queries.typeDefinition(
      'scripts/Use',
      p.at('scripts/Use', 'pt'),
    );
    assert.equal(typeDef.start, p.at('scripts/Lib', 'Point('));

    const refs = p.queries.references(
      'scripts/Use',
      p.at('scripts/Use', 'Point'),
    );
    // Declaration, the {@link}, the doc type, the use, and `self` x2
    assert.equal(refs.length, 6);
    // Go to definition works from `self`
    const fromSelf = p.queries.definition(
      'scripts/Lib',
      p.at('scripts/Lib', 'self.x'),
    );
    assert.equal(fromSelf?.start, p.at('scripts/Lib', 'Point('));
    const withoutDecl = p.queries.references(
      'scripts/Use',
      p.at('scripts/Use', 'Point'),
      {
        includeDeclaration: false,
      },
    );
    assert.equal(withoutDecl.length, 5);
  });

  it('computes rename edits across files and docs', async function () {
    const p = await analyzeFiles({ 'scripts/Lib': lib, 'scripts/Use': use });
    const edits = p.queries.renameEdits(
      'scripts/Use',
      p.at('scripts/Use', 'Point'),
      'Vec',
    );
    // (`self` isn't renamed)
    assert.equal(edits.length, 4);
    assert.ok(edits.every((e) => e.newText === 'Vec'));
    for (const edit of edits) {
      const text = p.analyzer.getFile(edit.file)!.text;
      assert.equal(text.slice(edit.start, edit.end), 'Point');
    }
    // Natives, assets, invalid names and clashes are refused
    assert.equal(
      p.queries.canRename('scripts/Use', p.at('scripts/Use', 'pt') + 100),
      undefined,
    );
    assert.throws(() =>
      p.queries.renameEdits('scripts/Use', p.at('scripts/Use', 'pt'), '1bad'),
    );
    assert.throws(() =>
      p.queries.renameEdits('scripts/Use', p.at('scripts/Use', 'pt'), 'sum'),
    );
    assert.throws(() =>
      p.queries.renameEdits('scripts/Lib', p.at('scripts/Lib', 'x =') - 5, 'q'),
    );
  });

  it('refuses to rename natives and assets', async function () {
    const p = await analyzeFiles({
      'objects/o_thing/Create_0': 'show_debug_message(o_thing);',
    });
    const file = 'objects/o_thing/Create_0';
    assert.equal(
      p.queries.canRename(file, p.at(file, 'show_debug')),
      undefined,
    );
    assert.equal(p.queries.canRename(file, p.at(file, 'o_thing)')), undefined);
  });

  it('renames macros, enums and enum members', async function () {
    const p = await analyzeFiles({
      'scripts/Lib': '#macro LIMIT 10\nenum Dir { up, down }',
      'scripts/Use': 'var a = LIMIT;\nvar b = Dir.up;\nvar c = Dir.down;',
    });
    const texts = (edits: { file: string; start: number; end: number }[]) =>
      edits.map((e) => p.analyzer.getFile(e.file)!.text.slice(e.start, e.end));
    const macro = p.queries.renameEdits(
      'scripts/Use',
      p.at('scripts/Use', 'LIMIT'),
      'MAX',
    );
    assert.deepEqual(texts(macro), ['LIMIT', 'LIMIT']);
    const member = p.queries.symbolByPath('Dir.up')!;
    assert.equal(member.kind, 'enumMember');
    const memberEdits = p.queries.symbolRenameEdits(member, 'north');
    assert.deepEqual(texts(memberEdits), ['up', 'up']);
    assert.ok(memberEdits.every((e) => e.oldText === 'up'));
    // Clashes are within the enum
    assert.throws(
      () => p.queries.symbolRenameEdits(member, 'down'),
      /already exists/,
    );
    assert.equal(
      p.queries.symbolRenameEdits(p.queries.symbolByPath('Dir')!, 'Way').length,
      3,
    );
  });

  it('finds symbols by path', async function () {
    const p = await analyzeFiles(
      {
        'scripts/Lib': lib,
        'objects/o_parent/Create_0': 'hp = 10;',
        'objects/o_child/Create_0': 'event_inherited();\nspeed_bonus = hp;',
      },
      { assets: [{ name: 'o_child', kind: 'objects', parent: 'o_parent' }] },
    );
    assert.equal(p.queries.symbolByPath('add')?.kind, 'function');
    assert.equal(p.queries.symbolByPath('global.add')?.kind, 'function');
    assert.equal(p.queries.symbolByPath('Point.x')?.name, 'x');
    const inherited = p.queries.symbolByPath('o_child.hp');
    assert.equal(inherited?.owner, 'obj:o_parent');
    assert.equal(
      p.queries.symbolByPath('o_child.speed_bonus')?.name,
      'speed_bonus',
    );
    assert.equal(p.queries.symbolByPath('o_child.nope'), undefined);
    assert.equal(p.queries.symbolByPath('nope.x'), undefined);
  });

  it('computes asset rename edits, checking the new name', async function () {
    const p = await analyzeFiles({
      'objects/o_thing/Create_0': 'instance_create_depth(0, 0, 0, o_thing);',
      'scripts/Lib': 'function make() { return o_thing; }',
    });
    const edits = p.queries.assetRenameEdits('o_thing', 'o_item');
    assert.equal(edits.length, 2);
    assert.ok(edits.every((e) => e.oldText === 'o_thing'));
    // (e.g. scripts, which code doesn't refer to by name)
    assert.deepEqual(p.queries.assetRenameEdits('Lib', 'Library'), []);
    assert.throws(
      () => p.queries.assetRenameEdits('o_thing', 'make'),
      /already exists/,
    );
    assert.throws(
      () => p.queries.assetRenameEdits('o_thing', 'draw_sprite'),
      /already exists/,
    );
    assert.throws(
      () => p.queries.assetRenameEdits('o_thing', 'not valid'),
      /not a valid name/,
    );
  });

  it("renames a script's same-named function or constructor with it", async function () {
    const p = await analyzeFiles({
      'scripts/Compy/Compy': 'function Compy() constructor { bark = 1; }',
      'scripts/Helpers/Helpers': 'function helper() { return new Compy(); }',
      // Declares a function named after *another* script
      'scripts/Other/Other': 'function Helpers() {}',
      'objects/o_thing/Create_0': 'var c = new Compy(); var h = Helpers;',
    });
    assert.equal(p.queries.scriptFunction('Compy')?.kind, 'constructor');
    const edits = p.queries.assetRenameEdits('Compy', 'Doggo');
    assert.deepEqual(edits.map((e) => [e.file, e.oldText, e.newText]).sort(), [
      ['objects/o_thing/Create_0', 'Compy', 'Doggo'],
      ['scripts/Compy/Compy', 'Compy', 'Doggo'],
      ['scripts/Helpers/Helpers', 'Compy', 'Doggo'],
    ]);
    // A same-named function declared somewhere else isn't the script's
    assert.equal(p.queries.scriptFunction('Helpers'), undefined);
    assert.deepEqual(p.queries.assetRenameEdits('Helpers', 'Utils'), []);
    // The new name mustn't clash with the function's
    assert.throws(
      () => p.queries.assetRenameEdits('Compy', 'helper'),
      /already exists/,
    );
  });

  it('finds rename candidates in a file by name', async function () {
    const file = 'scripts/Lib';
    const p = await analyzeFiles({
      [file]: [
        'function a() { var n = 1; return n; }',
        'function b(n) { return n + 1; }',
        'function c() { return show_debug_message; }',
      ].join('\n'),
    });
    const all = p.queries.renameCandidates(file, 'n');
    assert.equal(all.length, 2);
    assert.deepEqual(
      all.map((c) => [c.symbol?.local, c.symbol?.kind]),
      [
        [true, 'variable'],
        [true, 'parameter'],
      ],
    );
    const lineTwo = p.at(file, 'function b');
    const one = p.queries.renameCandidates(file, 'n', {
      start: lineTwo,
      end: p.at(file, 'function c') - 1,
    });
    assert.equal(one.length, 1);
    assert.equal(one[0].symbol?.kind, 'parameter');
    assert.equal(one[0].blocker, undefined);
    const native = p.queries.renameCandidates(file, 'show_debug_message');
    assert.match(native[0].blocker!, /Built-in/);
  });

  it('refuses to rename variables defined in the object editor', async function () {
    const p = await analyzeFiles(
      { 'objects/o_thing/Step_0': 'hp -= 1;' },
      {
        assets: [
          {
            name: 'o_thing',
            kind: 'objects',
            variables: [
              { name: 'hp', varType: 0, file: 'objects/o_thing/o_thing.yy' },
            ],
          },
        ],
      },
    );
    const hp = p.queries.symbolByPath('o_thing.hp')!;
    assert.match(p.queries.renameBlocker(hp)!, /object editor/);
    assert.equal(
      p.queries.canRename(
        'objects/o_thing/Step_0',
        p.at('objects/o_thing/Step_0', 'hp'),
      ),
      undefined,
    );
  });

  it('produces semantic tokens', async function () {
    const p = await analyzeFiles({ 'scripts/Lib': lib, 'scripts/Use': use });
    const tokens = p.queries.semanticTokens('scripts/Use');
    const tokenAt = (needle: string) =>
      tokens.find((t) => t.start === p.at('scripts/Use', needle));
    assert.equal(tokenAt('Point')?.type, 'class');
    assert.equal(tokenAt('add')?.type, 'function');
    assert.deepEqual(tokenAt('pt')?.modifiers, ['local', 'declaration']);
    const lib2 = p.queries.semanticTokens('scripts/Lib');
    const param = lib2.find((t) => t.start === p.at('scripts/Lib', 'x, y'));
    assert.equal(param?.type, 'parameter');
  });

  it('lists workspace symbols', async function () {
    const p = await analyzeFiles({ 'scripts/Lib': lib });
    const names = p.queries
      .workspaceSymbols('')
      .map((s) => `${s.container ?? ''}.${s.name}`);
    assert.ok(names.includes('.Point'));
    assert.ok(names.includes('.add'));
    assert.ok(names.includes('Point.x'));
    assert.deepEqual(
      p.queries.workspaceSymbols('ADD').map((s) => s.name),
      ['add'],
    );
  });

  it('offers struct members and doc comment contexts for completion', async function () {
    const p = await analyzeFiles({
      'scripts/A':
        'var s = {\n  a: 1,\n  \n};\n/// @param {Real} x\nfunction f(x) {}',
    });
    const members = p.queries.structMembersAt(
      'scripts/A',
      p.at('scripts/A', '  \n') + 1,
    );
    assert.deepEqual(
      members?.map((m) => m.name),
      ['a'],
    );
    assert.ok(p.queries.docCommentAt('scripts/A', p.at('scripts/A', '{Real}')));
    assert.ok(p.queries.typeNames().includes('Id.DsMap'));
  });
});
