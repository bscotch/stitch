import { Yy } from '@bscotch/yy';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  findGroupAssignment,
  groupAssignmentsField,
  groupKinds,
  locateGroupAssignment,
  locateJsonProperties,
  renameGroupFolderInSource,
  setGroupAssignmentInSource,
} from './groups.ts';
import { applyGroupAssignments, loadProjectConfig } from './project.ts';
import { stitchConfigSchema } from './schema.ts';

for (const kind of groupKinds) {
  const field = groupAssignmentsField(kind);
  const config = (assignments: Record<string, string>) =>
    stitchConfigSchema.parse({ [field]: assignments });

  describe(`Group assignments: ${kind}`, function () {
    it('locates assignments in source', function () {
      const text = `{
        "other": { "A": "x" },
        "${field}": { "A": "a", "\\\\A//b/": "b", "C": "1", "C": "2" }
      }`;
      const find = (folder: string, source = text) => {
        const found = locateGroupAssignment(source, kind, folder);
        return found && source.slice(found.start, found.valueEnd);
      };
      assert.equal(find('A'), '"A": "a"');
      assert.equal(find('a/B'), '"\\\\A//b/": "b"');
      assert.equal(find('C'), '"C": "2"');
      assert.equal(find('D'), undefined);
      assert.equal(find('A', '{}'), undefined);
      assert.equal(find('A', ''), undefined);
      assert.equal(find('A', `{"${field}": 3}`), undefined);
      assert.equal(find('A', `{"${field}": {"A": "a", "B`), '"A": "a"');
    });

    it('finds the most specific assignment', function () {
      const c = config({ A: 'a', 'A/B/C': 'c', 'A/B': 'b', AB: 'ab' });
      const find = (folder: string) =>
        findGroupAssignment(kind, folder, c)?.group;
      assert.equal(find('A'), 'a');
      assert.equal(find('A/X'), 'a');
      assert.equal(find('A/B'), 'b');
      assert.equal(find('A/B/C/D'), 'c');
      assert.equal(find('AB'), 'ab');
      assert.equal(find('ABC'), undefined);
      assert.equal(find(''), undefined);
    });

    it('ignores case and separators, and root assignments', function () {
      const c = config({ 'some\\Folder/': 'a', '/': 'root', '': 'root' });
      assert.equal(findGroupAssignment(kind, 'Some/folder/Sub', c)?.group, 'a');
      assert.equal(findGroupAssignment(kind, 'Other', c), undefined);
      const other = kind === 'audio' ? 'texture' : 'audio';
      assert.equal(findGroupAssignment(other, 'Some/Folder', c), undefined);
    });

    it('edits assignments without changing anything else', function () {
      const source = [
        '{',
        '\t"zzz": ["keep",   "this"],',
        `\t"${field}": {"A": "a", "B": "b"},`,
        '\t"newSpriteRules": { "allowedNames": ["^sp_\\"}{"] }',
        '}',
        '',
      ].join('\r\n');
      const expected = (block: string) =>
        source.replace('{"A": "a", "B": "b"}', block);
      assert.equal(
        setGroupAssignmentInSource(source, kind, 'C/D/', 'c'),
        expected(
          '{\r\n\t\t"A": "a",\r\n\t\t"B": "b",\r\n\t\t"C/D": "c"\r\n\t}',
        ),
      );
      assert.equal(
        setGroupAssignmentInSource(source, kind, 'a', 'new'),
        expected('{\r\n\t\t"A": "new",\r\n\t\t"B": "b"\r\n\t}'),
      );
      assert.equal(
        setGroupAssignmentInSource(source, kind, 'A', undefined),
        expected('{\r\n\t\t"B": "b"\r\n\t}'),
      );
      // No-ops
      assert.equal(setGroupAssignmentInSource(source, kind, 'A', 'a'), source);
      assert.equal(
        setGroupAssignmentInSource(source, kind, 'X', undefined),
        source,
      );
      assert.throws(() => setGroupAssignmentInSource(source, kind, '/', 'a'));
      assert.throws(() => setGroupAssignmentInSource('{"a"', kind, 'A', 'a'));
    });

    it('adds the block if there is none', function () {
      for (const source of ['', '{}', '{\n}\n', '{\n  "a": {"b": [1]}\n}\n']) {
        const result = setGroupAssignmentInSource(source, kind, 'A', 'a');
        assert.deepEqual(JSON.parse(result)[field], { A: 'a' }, source);
      }
      assert.equal(
        setGroupAssignmentInSource('{\n  "a": {"b": [1]}\n}\n', kind, 'A', 'a'),
        `{\n  "a": {"b": [1]},\n  "${field}": {\n    "A": "a"\n  }\n}\n`,
      );
    });

    it('follows renamed folders', function () {
      const source = JSON.stringify({
        [field]: { 'A/B': 'b', 'a/b/C': 'c', 'A/BB': 'bb', 'X/C': 'kept' },
      });
      assert.deepEqual(
        JSON.parse(renameGroupFolderInSource(source, 'A/B', 'X'))[field],
        { X: 'b', 'A/BB': 'bb', 'X/C': 'kept' },
      );
      assert.equal(renameGroupFolderInSource(source, 'Nope', 'X'), source);
      assert.equal(renameGroupFolderInSource('', 'A', 'X'), '');
    });
  });
}

describe('Locating JSON properties', function () {
  it('finds top-level properties only', function () {
    const text = '{"a": {"b": 1}, "c": [{"d": ","}], "e": "}" , "f": true}';
    assert.deepEqual(
      locateJsonProperties(text).map((p) => [
        p.name,
        text.slice(p.start, p.start + 3),
        text.slice(p.valueStart, p.valueEnd),
      ]),
      [
        ['a', '"a"', '{"b": 1}'],
        ['c', '"c"', '[{"d": ","}]'],
        ['e', '"e"', '"}"'],
        ['f', '"f"', 'true'],
      ],
    );
  });

  it('tolerates invalid JSON', function () {
    for (const text of ['', '{', '{"a"', '{"a":', '{"a": {"b" "c"', ']}{"a']) {
      locateJsonProperties(text);
    }
  });
});

describe('Applying group assignments', function () {
  const dirs: string[] = [];
  after(async () => {
    for (const dir of dirs) await fs.rm(dir, { recursive: true, force: true });
  });

  async function sandbox(config: object) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'stitch-config-'));
    dirs.push(dir);
    await fs.cp(path.resolve('../parser/samples/project'), dir, {
      recursive: true,
    });
    await fs.writeFile(
      path.join(dir, 'stitch.config.json'),
      JSON.stringify(config),
    );
    return {
      yyp: path.join(dir, 'project.yyp'),
      sprite: path.join(dir, 'sprites/sp_new/sp_new.yy'),
    };
  }

  it('assigns groups, even without any sounds', async function () {
    const { yyp, sprite } = await sandbox({
      textureGroupAssignments: { 'stuff/': 'Grp' },
      audioGroupAssignments: { Stuff: 'Aud' },
    });
    assert.deepEqual(
      (await applyGroupAssignments(yyp)).changed.map((f) => path.basename(f)),
      ['sp_new.yy'],
    );
    assert.deepEqual((await Yy.read(sprite, 'sprites')).textureGroupId, {
      name: 'Grp',
      path: 'texturegroups/Grp',
    });
    const project = await Yy.read(yyp, 'project');
    assert.ok(project.TextureGroups.some((g) => g.name === 'Grp'));
    assert.ok(project.AudioGroups.some((g) => g.name === 'Aud'));
    assert.deepEqual((await applyGroupAssignments(yyp)).changed, []);
  });

  it('uses existing groups, ignoring case', async function () {
    const { yyp, sprite } = await sandbox({
      textureGroupAssignments: { Stuff: 'default' },
    });
    const before = await fs.readFile(yyp, 'utf8');
    assert.deepEqual((await applyGroupAssignments(yyp)).changed, []);
    assert.equal(await fs.readFile(yyp, 'utf8'), before);
    assert.equal(
      (await Yy.read(sprite, 'sprites')).textureGroupId.name,
      'Default',
    );
  });

  it('reports files that could not be updated', async function () {
    const { yyp, sprite } = await sandbox({
      textureGroupAssignments: { Stuff: 'Grp' },
    });
    await fs.writeFile(sprite, '{');
    await assert.rejects(() => applyGroupAssignments(yyp), /sp_new/);
  });

  it('accepts relative paths', async function () {
    const { yyp } = await sandbox({ textureGroupAssignments: { A: 'a' } });
    const cwd = process.cwd();
    try {
      process.chdir(path.dirname(yyp));
      const config = await loadProjectConfig('project.yyp');
      assert.deepEqual(config.textureGroupAssignments, { A: 'a' });
    } finally {
      process.chdir(cwd);
    }
  });
});
