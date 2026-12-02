import { Yy, yySoundSchema, type YySound } from '@bscotch/yy';
import type { SoundProperties } from '@local-vscode/shared';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applySoundChanges,
  findActualSoundChanges,
  listUnsupportedSoundProperties,
  readSoundProperties,
} from '../../src/soundEdits.mts';

describe('sound edits', () => {
  const context = {
    audioGroups: ['audiogroup_default', 'music'],
    isAssigned: false,
  };
  /** A sound in the format of GameMaker 2024.1400 and later */
  const createV2 = (): YySound =>
    yySoundSchema.parse({
      $GMSound: 'v2',
      '%Name': 'snd_test',
      name: 'snd_test',
      parent: { name: 'Sounds', path: 'folders/Sounds.yy' },
      soundFile: 'snd_test.wav',
    });
  /** A sound in the format of older versions of GameMaker */
  const createV1 = (): YySound =>
    yySoundSchema.parse({
      $GMSound: '',
      '%Name': 'snd_test',
      name: 'snd_test',
      parent: { name: 'Sounds', path: 'folders/Sounds.yy' },
      soundFile: 'snd_test.wav',
      type: 0,
    });

  /** Apply changes to a new sound, and list the yy fields that changed */
  function apply(
    changes: Partial<SoundProperties>,
    options: Partial<typeof context> & { create?: () => YySound } = {},
  ) {
    const { create = createV2, ...rest } = options;
    const yy = create();
    const before = structuredClone(yy) as Record<string, unknown>;
    applySoundChanges(yy, changes, { ...context, ...rest });
    const after = yy as Record<string, unknown>;
    const changed = [
      ...new Set([...Object.keys(after), ...Object.keys(before)]),
    ]
      .filter(
        (field) =>
          JSON.stringify(after[field]) !== JSON.stringify(before[field]),
      )
      .sort();
    return { yy, changed };
  }

  it('are read from either format', () => {
    assert.deepEqual(readSoundProperties(createV2()), {
      volume: 1,
      compression: 0,
      conversionMode: 0,
      channelFormat: 1,
      sampleRate: 44100,
      bitDepth: 1,
      compressionQuality: 4,
      audioGroup: 'audiogroup_default',
      exportDir: '',
    });
    assert.equal(readSoundProperties(createV1()).channelFormat, 0);
    assert.deepEqual(listUnsupportedSoundProperties(createV2()), []);
    assert.deepEqual(listUnsupportedSoundProperties(createV1()).sort(), [
      'compressionQuality',
      'exportDir',
    ]);
  });

  it('only change the fields that they are for', () => {
    assert.deepEqual(apply({}).changed, []);
    const changes: Partial<SoundProperties> = {
      volume: 0.5,
      compression: 3,
      conversionMode: 1,
      channelFormat: 2,
      sampleRate: 22050,
      bitDepth: 0,
      compressionQuality: 10,
      exportDir: 'music',
    };
    for (const [field, value] of Object.entries(changes)) {
      const { yy, changed } = apply({ [field]: value });
      assert.deepEqual(changed, [field], field);
      assert.equal(
        readSoundProperties(yy)[field as keyof SoundProperties],
        value,
      );
    }
    const { yy } = apply(changes);
    assert.deepEqual(readSoundProperties(yy), {
      ...changes,
      audioGroup: 'audiogroup_default',
    });
    // (Still valid)
    assert.ok(Yy.stringify(yy, 'sounds'));
  });

  it('set the channel format of older formats', () => {
    const { yy, changed } = apply({ channelFormat: 1 }, { create: createV1 });
    assert.deepEqual(changed, ['type']);
    assert.equal(readSoundProperties(yy).channelFormat, 1);
  });

  it("can't set what older formats don't have", () => {
    for (const changes of [{ compressionQuality: 5 }, { exportDir: 'x' }]) {
      const yy = createV1();
      const before = structuredClone(yy);
      assert.throws(
        () => applySoundChanges(yy, { volume: 0.5, ...changes }, context),
        /upgraded to GameMaker 2024\.1400/,
      );
      assert.deepEqual(yy, before);
    }
  });

  it('set the audio group, unless it is assigned', () => {
    const { yy, changed } = apply({ audioGroup: 'music' });
    assert.deepEqual(changed, ['audioGroupId']);
    assert.deepEqual(yy.audioGroupId, {
      name: 'music',
      path: 'audiogroups/music',
    });
    assert.throws(() => apply({ audioGroup: 'Nope' }), /no audio group/);
    assert.throws(
      () => apply({ audioGroup: 'music' }, { isAssigned: true }),
      /assigned by the Stitch config/,
    );
    // Other properties can still be changed
    apply({ volume: 0.5 }, { isAssigned: true });
  });

  it('must be valid', () => {
    const invalid: Record<string, unknown>[] = [
      { volume: -0.1 },
      { volume: 1.1 },
      { volume: NaN },
      { volume: '1' },
      { compression: 4 },
      { conversionMode: 2 },
      { channelFormat: 3 },
      { sampleRate: 44000 },
      { bitDepth: 2 },
      { compressionQuality: -1 },
      { compressionQuality: 11 },
      { compressionQuality: 4.5 },
      { audioGroup: '' },
      { exportDir: null },
      { soundFile: 'x.wav' },
      { toString: 5 },
    ];
    for (const changes of invalid) {
      const yy = createV2();
      const before = structuredClone(yy);
      assert.throws(
        () => applySoundChanges(yy, { volume: 0.5, ...changes }, context),
        /Invalid value/,
        JSON.stringify(changes),
      );
      assert.deepEqual(yy, before);
    }
  });

  it('are ignored if they change nothing', () => {
    const yy = createV2();
    assert.deepEqual(findActualSoundChanges(yy, readSoundProperties(yy)), {});
    assert.deepEqual(
      findActualSoundChanges(yy, { volume: 1, compression: 1 }),
      { compression: 1 },
    );
  });
});
