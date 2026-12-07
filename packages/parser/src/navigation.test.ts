import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CallHierarchyCall, OutlineNode } from './navigation.ts';
import { analyzeFiles } from './test.lib.ts';

const lib = [
  '#region Points',
  '/// Makes a point.',
  'function Point(x, y = 0) constructor {',
  '  self.x = x;',
  '  self.y = y;',
  '  static len = function () { return sqrt(sq(x)); };',
  '  static add = function (other) { return new Point(x + other.x, y); };',
  '}',
  '#endregion',
  'enum Dir { up, down }',
  '#macro SPEED 4',
  'globalvar gv;',
  'global.thing = { a: 1, f: function () { return helper(); } };',
  'function helper() { var p = new Point(1, 2); var n = 3; return p.len(); }',
  'function outer() {',
  '  var inner = function () { helper(); };',
  '  inner();',
  '  array_map([1], function (v) { return helper(); });',
  '}',
].join('\n');
const step = [
  'hp = 10;',
  'speed_x = SPEED;',
  'helper();',
  'function on_hit() { hp -= 1; helper(); }',
].join('\n');

type Stripped = { name: string; kind: string; children?: Stripped[] };
const strip = (n: OutlineNode): Stripped => ({
  name: n.name,
  kind: n.kind,
  ...(n.children.length ? { children: n.children.map(strip) } : {}),
});
const describeCall = (c: CallHierarchyCall) =>
  `${c.item.name} (${c.item.kind}) ${c.item.file}`;

function project() {
  return analyzeFiles({ 'scripts/Lib': lib, 'objects/o_x/Step_0': step });
}

describe('Navigation', function () {
  it('outlines declarations, nesting members and regions', async function () {
    const p = await project();
    assert.deepEqual(p.queries.documentOutline('scripts/Lib').map(strip), [
      {
        name: 'Points',
        kind: 'region',
        children: [
          {
            name: 'Point',
            kind: 'constructor',
            children: [
              { name: 'x', kind: 'field' },
              { name: 'y', kind: 'field' },
              { name: 'len', kind: 'method' },
              { name: 'add', kind: 'method' },
            ],
          },
        ],
      },
      {
        name: 'Dir',
        kind: 'enum',
        children: [
          { name: 'up', kind: 'enumMember' },
          { name: 'down', kind: 'enumMember' },
        ],
      },
      { name: 'SPEED', kind: 'macro' },
      { name: 'gv', kind: 'variable' },
      {
        name: 'thing',
        kind: 'struct',
        children: [
          { name: 'a', kind: 'field' },
          { name: 'f', kind: 'method' },
        ],
      },
      // (Local variables are left out, unless they hold functions)
      { name: 'helper', kind: 'function' },
      {
        name: 'outer',
        kind: 'function',
        children: [{ name: 'inner', kind: 'function' }],
      },
    ]);
    const outline = p.queries.documentOutline('scripts/Lib');
    const point = outline[0].children[0];
    assert.equal(point.symbol?.id, 'global/Point');
    assert.equal(lib.slice(point.nameStart, point.nameEnd), 'Point');
    assert.match(lib.slice(point.start, point.end), /^function Point.*\}$/s);
  });

  it('outlines the instance variables an event declares', async function () {
    const p = await project();
    assert.deepEqual(
      p.queries.documentOutline('objects/o_x/Step_0').map(strip),
      [
        { name: 'hp', kind: 'field' },
        { name: 'speed_x', kind: 'field' },
        { name: 'on_hit', kind: 'method' },
      ],
    );
  });

  it('finds what calls a function', async function () {
    const p = await project();
    const helper = p.queries.callableAt(
      'scripts/Lib',
      p.at('scripts/Lib', 'helper()', 1),
    )!;
    assert.equal(helper.id, 'fn:helper');
    assert.equal(lib.slice(helper.nameStart, helper.nameEnd), 'helper');
    const incoming = p.queries.incomingCalls(helper);
    assert.deepEqual(incoming.map(describeCall), [
      'o_x (Step_0) (file) objects/o_x/Step_0',
      'on_hit (method) objects/o_x/Step_0',
      'f (method) scripts/Lib',
      'inner (function) scripts/Lib',
      '<function> (function) scripts/Lib',
    ]);
    for (const call of incoming) {
      for (const range of call.ranges) {
        const text = call.item.file === 'scripts/Lib' ? lib : step;
        assert.equal(text.slice(range.start, range.end), 'helper');
      }
    }
  });

  it('finds what a function calls', async function () {
    const p = await project();
    const helper = p.queries.callableAt(
      'scripts/Lib',
      p.at('scripts/Lib', 'helper()'),
    )!;
    const outgoing = p.queries.outgoingCalls(helper);
    assert.deepEqual(outgoing.map(describeCall), [
      'Point (constructor) scripts/Lib',
      'len (method) scripts/Lib',
    ]);
    assert.equal(
      lib.slice(outgoing[1].ranges[0].start, outgoing[1].ranges[0].end),
      'len',
    );

    // Calls in nested functions belong to those functions, and built-ins
    // are left out
    const outer = p.queries.callableAt(
      'scripts/Lib',
      p.at('scripts/Lib', 'outer'),
    )!;
    assert.deepEqual(p.queries.outgoingCalls(outer).map(describeCall), [
      'inner (function) scripts/Lib',
    ]);

    // A file's top-level code
    const event = p.queries.enclosingCallable('objects/o_x/Step_0', 0)!;
    assert.equal(event.kind, 'file');
    assert.deepEqual(p.queries.outgoingCalls(event).map(describeCall), [
      'helper (function) scripts/Lib',
    ]);
  });

  it('resolves methods assigned to statics', async function () {
    const p = await project();
    const add = p.queries.callableAt(
      'scripts/Lib',
      p.at('scripts/Lib', 'add'),
    )!;
    assert.equal(add.name, 'add');
    assert.equal(add.kind, 'method');
    assert.equal(add.symbol?.id, 'struct:Point/add');
    assert.deepEqual(p.queries.outgoingCalls(add).map(describeCall), [
      'Point (constructor) scripts/Lib',
    ]);
  });
});
