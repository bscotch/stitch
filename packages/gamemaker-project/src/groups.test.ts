import { groupKinds, type GroupKind } from '@bscotch/stitch-config';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { deflateSync } from 'node:zlib';
import type { Asset } from './asset.ts';
import { listGroupNames } from './groups.ts';
import { importAssets } from './import.ts';
import type { GameMakerProject } from './project.ts';
import { assertMatchesDisk, openSandbox, readYy } from './test.lib.ts';
import { exists } from './util.ts';

/** (The sample's config has naming rules, which aren't relevant here) */
async function openEmpty(sample?: string) {
  const project = await openSandbox(sample);
  const file = path.join(project.dir, 'stitch.config.json');
  await fs.writeFile(file, '{}');
  await project.reconcile([file]);
  return project;
}

/** Enough of a PNG for its size to be read */
function makePng(): Buffer {
  const header = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'latin1');
  ihdr.writeUInt32BE(8, 8);
  ihdr.writeUInt32BE(8, 12);
  return Buffer.concat([header, ihdr, deflateSync(Buffer.alloc(8))]);
}

for (const kind of groupKinds) {
  const field = `${kind}GroupAssignments` as const;
  const idField = `${kind}GroupId` as const;
  const defaultGroup = kind === 'texture' ? 'Default' : 'audiogroup_default';

  const configFile = (project: GameMakerProject) =>
    path.join(project.dir, 'stitch.config.json');

  async function setConfig(
    project: GameMakerProject,
    assignments: Record<string, string>,
  ) {
    const file = configFile(project);
    await fs.writeFile(file, JSON.stringify({ [field]: assignments }, null, 2));
    await project.reconcile([file]);
  }

  async function create(project: GameMakerProject, assetPath: string) {
    const source = path.join(project.dir, '..', 'source');
    await fs.writeFile(source + '.png', makePng());
    await fs.writeFile(source + '.ogg', '');
    return kind === 'texture'
      ? await project.createSprite(assetPath, source + '.png')
      : await project.createSound(assetPath, source + '.ogg');
  }

  const groupNames = (project: GameMakerProject) =>
    listGroupNames(project.yyp, kind);

  async function assertGroup(asset: Asset, name: string) {
    const expected = { name, path: `${kind}groups/${name}` };
    assert.deepEqual((asset.yy as any)[idField], expected);
    assert.deepEqual((await readYy(asset.yyPath))[idField], expected);
  }

  describe(`Groups: ${kind}`, function () {
    it('puts new assets in their assigned group', async function () {
      const project = await openEmpty();
      await setConfig(project, { A: 'GroupA', 'A/B': 'GroupB' });
      assert.ok(!groupNames(project).includes('GroupA'));
      const a = await create(project, 'A/sp_a');
      await assertGroup(a, 'GroupA');
      // Only creating what's needed
      assert.deepEqual(groupNames(project), [defaultGroup, 'GroupA']);
      await assertGroup(await create(project, 'a/b/C/sp_b'), 'GroupB');
      await assertGroup(await create(project, 'Other/sp_c'), defaultGroup);
      await assertGroup(await create(project, 'sp_root'), defaultGroup);
      // Duplicates
      await assertGroup(await project.duplicateAsset(a, 'A/B/sp_a2'), 'GroupB');
      await assertGroup(await project.duplicateAsset(a, 'X/sp_a3'), 'GroupA');
      await assertMatchesDisk(project, assert);
    });

    it('puts adopted assets in their assigned group', async function () {
      const project = await openEmpty();
      const original = await create(project, 'Other/sp_a');
      await setConfig(project, { A: 'GroupA' });
      const dir = path.join(path.dirname(original.dir), 'sp_adopted');
      await fs.mkdir(dir);
      const yy = (await fs.readFile(original.yyPath, 'utf8')).replaceAll(
        'sp_a"',
        'sp_adopted"',
      );
      await fs.writeFile(path.join(dir, 'sp_adopted.yy'), yy);
      await assertGroup(
        await project.adoptAsset(original.kind, 'A/sp_adopted'),
        'GroupA',
      );
    });

    it('puts imported assets in their assigned group', async function () {
      const source = await openEmpty();
      await setConfig(source, { A: 'GroupA' });
      const asset = await create(source, 'A/sp_a');
      const target = await openEmpty('target');
      // (Even if it's the group they came with)
      await setConfig(target, { A: 'GroupA' });
      await importAssets(source, target, { sourceAsset: asset.name });
      await assertGroup(target.requireAsset('sp_a'), 'GroupA');
      assert.ok(groupNames(target).includes('GroupA'));
    });

    it('only updates mismatches', async function () {
      const project = await openEmpty();
      const a = await create(project, 'A/sp_a');
      const b = await create(project, 'B/sp_b');
      await setConfig(project, { A: 'GroupA', Empty: 'GroupEmpty' });
      await assertGroup(a, defaultGroup);
      assert.deepEqual(project.listGroupMismatches(), [
        {
          asset: a,
          kind,
          folder: 'A',
          current: defaultGroup,
          expected: 'GroupA',
        },
      ]);
      const other: GroupKind = kind === 'audio' ? 'texture' : 'audio';
      const none = { changed: [], failed: [] };
      for (const options of [{ kinds: [other] }, { assets: [b] }]) {
        assert.deepEqual(await project.applyGroupAssignments(options), none);
      }
      const { changed } = await project.applyGroupAssignments();
      assert.deepEqual(changed, [a]);
      await assertGroup(a, 'GroupA');
      await assertGroup(b, defaultGroup);
      assert.ok(!groupNames(project).includes('GroupEmpty'));
      await assertMatchesDisk(project, assert);

      // Doing it again changes nothing
      const before = await fs.stat(project.yypPath);
      assert.deepEqual(await project.applyGroupAssignments(), none);
      assert.equal((await fs.stat(project.yypPath)).mtimeMs, before.mtimeMs);
      // Unless all groups should be created
      await project.applyGroupAssignments({ createGroups: 'all' });
      assert.ok(groupNames(project).includes('GroupEmpty'));
    });

    it('has the assignments of individual assets', async function () {
      const project = await openEmpty();
      const a = await create(project, 'A/sp_a');
      const b = await create(project, 'B/sp_b');
      await setConfig(project, { A: 'GroupA' });
      const status = {
        kind,
        folder: 'A',
        current: defaultGroup,
        expected: 'GroupA',
      };
      assert.deepEqual(project.getGroupAssignment(a), status);
      assert.equal(project.getGroupAssignment(b), undefined);
      await project.applyGroupAssignments({ assets: [a] });
      status.current = 'GroupA';
      assert.deepEqual(project.getGroupAssignment(a), status);
    });

    it('puts assets in groups, creating them if needed', async function () {
      const project = await openEmpty();
      const a = await create(project, 'A/sp_a');
      const b = await create(project, 'B/sp_b');
      await project.setGroup(a, 'NewGroup');
      await assertGroup(a, 'NewGroup');
      assert.ok(groupNames(project).includes('NewGroup'));
      const before = groupNames(project);
      await project.setGroup(b, 'NEWGROUP');
      await assertGroup(b, 'NewGroup');
      assert.deepEqual(groupNames(project), before);
      await assertMatchesDisk(project, assert);
    });

    it('lists groups and what is in them', async function () {
      const project = await openEmpty();
      const a = await create(project, 'A/sp_a');
      const b = await create(project, 'A/B/sp_b');
      const b2 = await create(project, 'A/B/Sub/sp_B2');
      const b1 = await create(project, 'A/B/sp_b1');
      const none = await create(project, 'None/sp_none');
      const lost = await create(project, 'None/sp_lost');
      await setConfig(project, {
        A: 'groupa',
        'a/b': defaultGroup.toUpperCase(),
        Empty: 'Missing',
        'Other/': 'MISSING',
        'empty/': 'Ignored',
      });
      const setGroupId = async (asset: Asset, id: unknown) =>
        await project.updateYy(asset as Asset<any>, (yy: any) => {
          yy[idField] = id;
        });
      await setGroupId(lost, { name: 'Lost', path: `${kind}groups/Lost` });
      await project.setGroupAssignment(kind, 'A', 'GroupA');
      const list = () =>
        project
          .listGroups(kind)
          // (The sample has others)
          .map((g) => ({
            name: g.name,
            exists: g.exists,
            misassigned: g.misassigned.map((m) => [m.asset.name, m.expected]),
            unassigned: g.unassigned
              .map((u) => u.name)
              .filter((n) => [none.name, lost.name].includes(n)),
            assignments: g.assignments.map((f) => [
              f.folder,
              ...f.assets.map((i) => i.name),
            ]),
          }));
      const expected = [
        {
          name: defaultGroup,
          exists: true,
          misassigned: [[a.name, 'GroupA']],
          unassigned: [none.name],
          assignments: [['a/b', b.name, b1.name, b2.name]],
        },
        {
          name: 'GroupA',
          exists: true,
          misassigned: [] as string[][],
          unassigned: [],
          assignments: [['A']],
        },
        {
          name: 'Lost',
          exists: false,
          misassigned: [],
          unassigned: [lost.name],
          assignments: [],
        },
        {
          name: 'Missing',
          exists: false,
          misassigned: [],
          unassigned: [],
          assignments: [['Empty'], ['Other']],
        },
      ];
      assert.deepEqual(list(), expected);
      await project.applyGroupAssignments();
      expected[0].misassigned = [];
      expected[1].assignments[0].push(a.name);
      assert.deepEqual(list(), expected);
      await fs.rm(configFile(project));
      await project.reconcile([configFile(project)]);
      assert.deepEqual(
        list().map((g) => g.name),
        [defaultGroup, 'GroupA', 'Lost'],
      );
    });

    it('does not rewrite the yyp when all groups exist', async function () {
      const project = await openEmpty();
      const a = await create(project, 'A/sp_a');
      // (With formatting that would be lost)
      const yyp = await fs.readFile(project.yypPath, 'utf8');
      await fs.writeFile(project.yypPath, `${yyp}\n\n`);
      await project.reconcile();
      await setConfig(project, { A: defaultGroup });
      await project.updateYy(a as Asset<any>, (yy: any) => {
        yy[idField] = { name: 'Wrong', path: `${kind}groups/Wrong` };
      });
      await project.applyGroupAssignments();
      await assertGroup(a, defaultGroup);
      assert.equal(await fs.readFile(project.yypPath, 'utf8'), `${yyp}\n\n`);
    });

    it('uses existing groups, ignoring case', async function () {
      const project = await openEmpty();
      await setConfig(project, { A: defaultGroup.toUpperCase() });
      const a = await create(project, 'A/sp_a');
      await assertGroup(a, defaultGroup);
      assert.deepEqual(groupNames(project), [defaultGroup]);
      assert.deepEqual(project.listGroupMismatches(), []);
    });

    it('keeps the group of assets moved or renamed', async function () {
      const project = await openEmpty();
      await setConfig(project, { A: 'GroupA', B: 'GroupB' });
      const a = await create(project, 'A/sp_a');
      await project.moveAsset(a, 'Nowhere');
      await project.applyGroupAssignments();
      await assertGroup(a, 'GroupA');
      // Moves don't change groups until assignments are applied
      await project.moveAsset(a, 'B');
      await assertGroup(a, 'GroupA');
      const renamed = await project.renameAsset(a, 'sp_renamed');
      await assertGroup(renamed, 'GroupA');
      await project.applyGroupAssignments({ assets: [renamed] });
      await assertGroup(renamed, 'GroupB');
    });

    it('updates what it can', async function () {
      const project = await openEmpty();
      const a = await create(project, 'A/sp_a');
      const b = await create(project, 'A/sp_b');
      await setConfig(project, { A: 'GroupA' });
      await fs.writeFile(a.yyPath, '{');
      const { changed, failed } = await project.applyGroupAssignments();
      assert.deepEqual(changed, [b]);
      assert.deepEqual(
        failed.map((f) => f.asset),
        [a],
      );
    });

    it('edits assignments', async function () {
      const project = await openEmpty();
      await fs.rm(configFile(project));
      await project.reconcile([configFile(project)]);
      await project.setGroupAssignment(kind, 'A/B', 'GroupA');
      assert.deepEqual(project.config[field], { 'A/B': 'GroupA' });
      assert.ok(groupNames(project).includes('GroupA'));
      await project.setGroupAssignment(kind, 'A/B', undefined);
      assert.deepEqual(project.config[field], {});
      await assert.rejects(() => project.setGroupAssignment(kind, '', 'X'));
      assert.ok(!groupNames(project).includes('X'));
      await assertMatchesDisk(project, assert);
    });

    it('does not change an invalid config', async function () {
      const project = await openEmpty();
      await fs.writeFile(configFile(project), '{ "oops"');
      await assert.rejects(
        () => project.setGroupAssignment(kind, 'A', 'GroupA'),
        /Could not update the Stitch config/,
      );
      assert.equal(await fs.readFile(configFile(project), 'utf8'), '{ "oops"');
      assert.ok(!groupNames(project).includes('GroupA'));
      // It doesn't get in the way of other things, either
      await create(project, 'A/sp_a');
      await project.renameFolder('A', 'B');
      assert.equal(project.requireAsset('sp_a').folder, 'B');
    });

    it('restores the config if a change fails', async function () {
      const project = await openEmpty();
      await setConfig(project, { A: 'GroupA' });
      await create(project, 'A/sp_a');
      const before = await fs.readFile(configFile(project), 'utf8');
      await assert.rejects(() =>
        project.transaction(async (tx) => {
          await (project as any).editConfig(tx, () => '{}');
          throw new Error('Oops');
        }),
      );
      assert.equal(await fs.readFile(configFile(project), 'utf8'), before);
      assert.deepEqual(project.config[field], { A: 'GroupA' });
    });

    it('makes assignments follow renamed folders', async function () {
      const project = await openEmpty();
      await setConfig(project, {
        A: 'GroupA',
        'A/Sub': 'GroupSub',
        B: 'GroupB',
      });
      const a = await create(project, 'A/sp_a');
      const sub = await create(project, 'A/Sub/sp_sub');
      await project.renameFolder('A', 'New/A');
      assert.deepEqual(project.config[field], {
        'New/A': 'GroupA',
        'New/A/Sub': 'GroupSub',
        B: 'GroupB',
      });
      assert.deepEqual(project.listGroupMismatches(), []);
      // When merging, the destination's assignment is kept
      await project.renameFolder('New/A', 'B');
      assert.deepEqual(project.config[field], {
        'B/Sub': 'GroupSub',
        B: 'GroupB',
      });
      await project.applyGroupAssignments();
      await assertGroup(a, 'GroupB');
      await assertGroup(sub, 'GroupSub');
      assert.ok(await exists(a.yyPath));
      await assertMatchesDisk(project, assert);
    });
  });
}
