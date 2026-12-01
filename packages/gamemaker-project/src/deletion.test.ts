import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Asset } from './asset.ts';
import { planDeletion } from './deletion.ts';
import type { AssetDependency } from './import.ts';
import { openSandbox } from './test.lib.ts';

const names = (assets: Asset[]) => assets.map((a) => a.name).sort();

function codeDependency(user: Asset, used: Asset): AssetDependency {
  return {
    relationship: 'code',
    requiredBy: { name: user.name.toUpperCase(), kind: user.kind },
    requirement: { name: used.name.toUpperCase(), kind: used.kind },
  };
}

describe('planDeletion', function () {
  it('finds everything in folders', async function () {
    const project = await openSandbox();
    const a = await project.createScript('Del/scr_a');
    const b = await project.createScript('Del/Sub/scr_b');
    await project.createScript('Delete/scr_c');
    const plan = planDeletion(project, {
      assets: [a],
      folders: ['Del/Sub', 'DEL', 'Del'],
    });
    assert.deepEqual(names(plan.all.assets), ['scr_a', 'scr_b']);
    assert.equal(plan.all.folders.length, 1);
    assert.deepEqual(plan.unreferenced, plan.all);
    assert.equal(plan.referenced.size, 0);
    await project.deleteAssets(plan.all.assets, plan.all);
    assert.ok(!project.getAsset(b.name));
    assert.ok(!project.folders.includes('Del'));
  });

  it('keeps referenced assets, what they use, and their folders', async function () {
    const project = await openSandbox();
    // survivor -> a -> b -> c, and d -> a
    const survivor = await project.createObject('Other/o_survivor');
    const a = await project.createObject('Del/A/o_a');
    const b = await project.createObject('Del/B/Deep/o_b');
    const c = await project.createScript('Del/C/scr_c');
    const d = await project.createObject('Del/A/o_d');
    await project.createFolder('Del/Empty/Nested');
    await project.createFolder('Del/B/Empty');
    await project.setObjectParent(survivor, a);
    await project.setObjectParent(d, a);
    const dependencies = [
      codeDependency(survivor, a), // (Also its parent)
      codeDependency(a, b),
      codeDependency(b, a), // (A cycle)
      codeDependency(b, c),
      codeDependency(d, c),
    ];
    const plan = planDeletion(project, { folders: ['Del'], dependencies });
    assert.deepEqual([...plan.referenced], [[a, [survivor]]]);
    assert.deepEqual(names(plan.kept), ['o_a', 'o_b', 'scr_c']);
    assert.deepEqual(names(plan.unreferenced.assets), ['o_d']);
    assert.deepEqual(plan.unreferenced.folders.sort(), [
      'Del/B/Empty',
      'Del/Empty',
    ]);

    await project.deleteAssets(plan.unreferenced.assets, plan.unreferenced);
    assert.ok(project.folders.includes('Del/B/Deep'));
    assert.ok(!project.folders.some((f) => f.startsWith('Del/Empty')));
  });

  it('ignores references among the targets', async function () {
    const project = await openSandbox();
    const a = await project.createObject('o_a');
    const b = await project.createObject('o_b');
    const dependencies = [codeDependency(a, b), codeDependency(b, a)];
    const plan = planDeletion(project, { assets: [a, b], dependencies });
    assert.equal(plan.referenced.size, 0);
    assert.deepEqual(names(plan.unreferenced.assets), ['o_a', 'o_b']);
    const partial = planDeletion(project, { assets: [a], dependencies });
    assert.deepEqual([...partial.referenced], [[a, [b]]]);
    assert.deepEqual(partial.unreferenced.assets, []);
  });

  it('leaves out assets that no longer exist', async function () {
    const project = await openSandbox();
    const a = await project.createScript('scr_a');
    await project.deleteAsset(a);
    assert.deepEqual(planDeletion(project, { assets: [a] }).all.assets, []);
  });
});
