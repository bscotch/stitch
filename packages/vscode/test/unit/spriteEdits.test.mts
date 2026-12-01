import { Yy, yySpriteSchema, type YySprite } from '@bscotch/yy';
import type { SpriteProperties } from '@local-vscode/shared';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applySpriteChanges,
  findActualChanges,
  readSpriteProperties,
} from '../../src/spriteEdits.mts';

describe('sprite edits', () => {
  const context = { textureGroups: ['Default', 'Other'], isAssigned: false };
  const create = (): YySprite =>
    yySpriteSchema.parse({
      name: 'sp_test',
      width: 30,
      height: 20,
      origin: 4,
      frames: [{}],
    }) as YySprite;

  /** Apply changes to a new sprite, and list the yy fields that changed */
  function apply(
    changes: Partial<SpriteProperties>,
    options: Partial<typeof context> = {},
  ) {
    const yy = create();
    const before = structuredClone(yy);
    applySpriteChanges(yy, changes, { ...context, ...options });
    const changed = [
      ...Object.keys(yy).filter((k) => k !== 'sequence'),
      ...Object.keys(yy.sequence).map((k) => `sequence.${k}`),
    ].filter((field) => {
      const get = (data: any) =>
        field.split('.').reduce((value, key) => value[key], data);
      return JSON.stringify(get(yy)) !== JSON.stringify(get(before));
    });
    return { yy, changed: changed.sort() };
  }

  it('only change the fields that they are for', () => {
    assert.deepEqual(apply({}).changed, []);
    assert.deepEqual(apply({ xorigin: 5 }).changed, [
      'origin',
      'sequence.xorigin',
    ]);
    assert.deepEqual(
      apply({ playbackSpeed: 0, playbackSpeedType: 1 }).changed,
      ['sequence.playbackSpeed', 'sequence.playbackSpeedType'],
    );
    for (const field of [
      'HTile',
      'VTile',
      'For3D',
      'preMultiplyAlpha',
      'edgeFiltering',
    ] as const) {
      const { yy, changed } = apply({ [field]: true });
      assert.deepEqual(changed, [field]);
      assert.equal(yy[field], true);
      assert.equal(readSpriteProperties(yy)[field], true);
    }
    const { yy, changed } = apply({
      collisionKind: 3,
      bbox: { left: 1, top: 2, right: 3, bottom: 4 },
    });
    assert.deepEqual(changed, [
      'bbox_bottom',
      'bbox_left',
      'bbox_right',
      'bbox_top',
      'collisionKind',
    ]);
    assert.deepEqual(readSpriteProperties(yy).bbox, {
      left: 1,
      top: 2,
      right: 3,
      bottom: 4,
    });
    // (Still valid)
    assert.ok(Yy.stringify(yy, 'sprites'));
  });

  it('keep the origin mode in line with the position', () => {
    const originOf = (changes: Partial<SpriteProperties>, stored = 4) => {
      const yy = create();
      yy.origin = stored as YySprite['origin'];
      applySpriteChanges(yy, findActualChanges(yy, changes), context);
      return [yy.origin, yy.sequence.xorigin, yy.sequence.yorigin];
    };
    assert.deepEqual(
      originOf({ origin: 8, xorigin: 30, yorigin: 20 }),
      [8, 30, 20],
    );
    // Only the mode changes
    assert.deepEqual(
      originOf({ origin: 9, xorigin: 0, yorigin: 0 }),
      [9, 0, 0],
    );
    // Only the position changes
    assert.deepEqual(
      originOf({ origin: 4, xorigin: 15, yorigin: 10 }),
      [4, 15, 10],
    );
    assert.deepEqual(originOf({ xorigin: 15 }), [9, 15, 0]);
  });

  it('set the texture group, unless it is assigned', () => {
    const { yy, changed } = apply({ textureGroup: 'Other' });
    assert.deepEqual(changed, ['textureGroupId']);
    assert.deepEqual(yy.textureGroupId, {
      name: 'Other',
      path: 'texturegroups/Other',
    });
    assert.throws(() => apply({ textureGroup: 'Nope' }), /no texture group/);
    assert.throws(
      () => apply({ textureGroup: 'Other' }, { isAssigned: true }),
      /assigned by the Stitch config/,
    );
    // Other properties can still be changed
    apply({ HTile: true }, { isAssigned: true });
  });

  it('set the bounds of full image masks', () => {
    const yy = create();
    yy.bbox_left = 5;
    yy.bbox_right = 10;
    applySpriteChanges(yy, { bboxMode: 1 }, context);
    assert.equal(yy.bboxMode, 1);
    assert.deepEqual(readSpriteProperties(yy).bbox, {
      left: 0,
      top: 0,
      right: 29,
      bottom: 19,
    });
    const automatic = create();
    automatic.bbox_left = 5;
    applySpriteChanges(automatic, { bboxMode: 0 }, context);
    assert.equal(automatic.bbox_left, 5);
  });

  it('must be valid', () => {
    const bbox = { left: 0, top: 0, right: 29, bottom: 19 };
    apply({ bbox });
    const invalid: Record<string, unknown>[] = [
      { origin: 10 },
      { xorigin: NaN },
      { xorigin: 1.5 },
      { yorigin: '1' },
      { playbackSpeed: -1 },
      { playbackSpeed: Infinity },
      { playbackSpeedType: 2 },
      { HTile: 1 },
      { textureGroup: '' },
      { bboxMode: 3 },
      { collisionKind: 0 },
      { bbox: null },
      { bbox: { ...bbox, right: 30 } },
      { bbox: { ...bbox, bottom: 20 } },
      { bbox: { ...bbox, left: -1 } },
      { bbox: { ...bbox, left: 10, right: 9 } },
      { bbox: { ...bbox, top: 0.5 } },
      { width: 5 },
      { toString: 5 },
    ];
    for (const changes of invalid) {
      const yy = create();
      const before = structuredClone(yy);
      assert.throws(
        () => applySpriteChanges(yy, { VTile: true, ...changes }, context),
        /Invalid value/,
        JSON.stringify(changes),
      );
      assert.deepEqual(yy, before);
    }
  });

  it('are ignored if they change nothing', () => {
    const yy = create();
    assert.deepEqual(findActualChanges(yy, readSpriteProperties(yy)), {});
    const bbox = { bottom: 19, right: 29, top: 0, left: 0 };
    assert.deepEqual(findActualChanges(yy, { bbox, HTile: true }), {
      HTile: true,
    });
    assert.deepEqual(findActualChanges(yy, { bbox: { ...bbox, top: 1 } }), {
      bbox: { ...bbox, top: 1 },
    });
  });
});
