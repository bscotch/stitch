import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { classifyYypPaths, findProjects, resolveProject } from './discovery.ts';

describe('classifyYypPaths', function () {
  const p = (...parts: string[]) => path.resolve('/work', ...parts);

  it('keeps projects in subfolders, and flags prefabs and nested copies', function () {
    const result = classifyYypPaths([
      p('repo', 'Game', 'Game.yyp'),
      p('repo', 'Game', 'prefabs', 'io.vendor.thing', 'io.vendor.thing.yyp'),
      p('repo', 'Game', 'tests', 'Fixture', 'Fixture.yyp'),
      p('repo', 'Server', 'Server.yyp'),
    ]);
    assert.deepEqual(
      result.map((r) => r.kind),
      ['project', 'prefab', 'nested', 'project'],
    );
  });

  it('recognizes prefabs even without their project, but not other "prefabs" folders', function () {
    const result = classifyYypPaths([
      p('prefabs', 'io.vendor.thing', 'io.vendor.thing.yyp'),
      p('Prefabs', 'MyGame', 'Game', 'Game.yyp'),
    ]);
    assert.deepEqual(
      result.map((r) => r.kind),
      ['prefab', 'project'],
    );
  });

  it('treats sibling folders with a shared prefix as separate', function () {
    const result = classifyYypPaths([
      p('Game', 'Game.yyp'),
      p('Game2', 'Game2.yyp'),
    ]);
    assert.deepEqual(
      result.map((r) => r.kind),
      ['project', 'project'],
    );
  });
});

describe('Finding projects', function () {
  async function makeTree(files: string[]) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'gmp-discovery-'));
    after(() => fs.rm(root, { recursive: true, force: true }));
    for (const file of files) {
      await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await fs.writeFile(path.join(root, file), '');
    }
    return root;
  }

  it('finds projects below a folder, but not inside projects or hidden folders', async function () {
    const root = await makeTree([
      'Game/Game.yyp',
      'Game/prefabs/thing/thing.yyp',
      'Game/tests/Fixture/Fixture.yyp',
      'tools/Server/Server.yyp',
      '.git/Hidden/Hidden.yyp',
      'node_modules/pkg/Pkg/Pkg.yyp',
    ]);
    assert.deepEqual(await findProjects(root), [
      path.join(root, 'Game', 'Game.yyp'),
      path.join(root, 'tools', 'Server', 'Server.yyp'),
    ]);
  });

  it('resolves the project a path is in, or the only one below it', async function () {
    const root = await makeTree([
      'repo/Game/Game.yyp',
      'repo/Game/objects/o_thing/Create_0.gml',
      'repo/Game/prefabs/thing/thing.yyp',
      'repo/Game/prefabs/thing/scripts/s/s.gml',
      'two/A/A.yyp',
      'two/B/B.yyp',
    ]);
    const game = path.join(root, 'repo', 'Game', 'Game.yyp');
    assert.equal(
      await resolveProject(
        path.join(root, 'repo/Game/objects/o_thing/Create_0.gml'),
      ),
      game,
    );
    // Inside a prefab: the project that uses it
    assert.equal(
      await resolveProject(path.join(root, 'repo/Game/prefabs/thing/scripts')),
      game,
    );
    assert.equal(await resolveProject(path.join(root, 'repo')), game);
    assert.equal(await resolveProject(game), game);
    await assert.rejects(
      resolveProject(path.join(root, 'two')),
      /Multiple GameMaker projects/,
    );
    await assert.rejects(
      resolveProject(path.join(root, 'nothing-here')),
      /No GameMaker project/,
    );
  });
});
