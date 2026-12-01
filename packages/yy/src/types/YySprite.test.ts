import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Yy } from '../Yy.ts';
import { resizeSprite, type SpriteMask } from './YySprite.lib.ts';
import type { YySprite } from './YySprite.ts';

function maskOf(sprite: SpriteMask) {
  const { bbox_left, bbox_top, bbox_right, bbox_bottom } = sprite;
  return [bbox_left, bbox_top, bbox_right, bbox_bottom];
}

type NumberLike = number;

function expectEqualNumbers(a: NumberLike, b: NumberLike, message?: string) {
  assert.ok(a != null);
  assert.ok(b != null);
  assert.equal(+a, +b, message);
}

function expectEqualLengths<
  T extends { length: NumberLike },
  U extends { length: NumberLike },
>(a: T, b: U, message?: string) {
  return expectEqualNumbers(a.length, b.length, message);
}

function expectFramesToMatchKeyframes(sprite: YySprite) {
  const frames = sprite.frames!;
  const keyframes = sprite.sequence.tracks[0].keyframes!.Keyframes!;
  expectEqualLengths(frames, keyframes);
  expectEqualLengths(frames, sprite.sequence);
  for (let i = 0; i < frames.length; i++) {
    assert.equal(
      frames[i].name,
      keyframes[i].Channels!['0'].Id!.name,
      `Frame name should be found in the index-matched Keyframe`,
    );
    expectEqualNumbers(
      keyframes[i].Key!,
      i,
      `Keyframe 'Key' field should match its index position.`,
    );
  }
}

describe('YySprite', function () {
  it('can create a sprite sparsely', function () {
    // Will throw if unsuccessful (though success doesn't guarantee correctness!)
    const sprite = Yy.populate(
      {
        name: 'my_sprite',
      },
      'sprites',
    );
    assert.equal(sprite.name, 'my_sprite');
    assert.equal(sprite.frames.length, 0);
    assert.equal(sprite.layers.length, 1);
    assert.equal(typeof sprite.layers[0].name, 'string');
    assert.ok(sprite.layers[0].name.length > 0);
    assert.equal(sprite.sequence.tracks.length, 1);
    assert.equal(sprite.sequence.tracks[0].keyframes.Keyframes.length, 0);
  });
  it('defaults to a mask that covers the frame', function () {
    const sprite = Yy.populate(
      { name: 'my_sprite', width: 30, height: 20 },
      'sprites',
    );
    assert.deepEqual(maskOf(sprite), [0, 0, 29, 19]);
    // Existing values are kept
    const existing = Yy.populate(
      {
        name: 'my_sprite',
        width: 30,
        height: 20,
        bbox_right: 30,
        bbox_bottom: 0,
      },
      'sprites',
    );
    assert.deepEqual(maskOf(existing), [0, 0, 30, 0]);
  });
  it('updates the mask when resized', function () {
    const resize = (
      mask: [number, number, number, number],
      width: number,
      height: number,
      bboxMode: YySprite['bboxMode'] = 2,
    ) => {
      const [bbox_left, bbox_top, bbox_right, bbox_bottom] = mask;
      const sprite = {
        bboxMode,
        bbox_left,
        bbox_top,
        bbox_right,
        bbox_bottom,
        width: 30,
        height: 20,
      };
      resizeSprite(sprite, { width, height });
      assert.deepEqual([sprite.width, sprite.height], [width, height]);
      return maskOf(sprite);
    };
    // Full, including those that go past the frame
    for (const full of [
      [0, 0, 29, 19],
      [0, 0, 30, 20],
      [-2, 0, 40, 40],
    ] as [number, number, number, number][]) {
      assert.deepEqual(resize(full, 50, 10), [0, 0, 49, 9]);
      assert.deepEqual(resize(full, 30, 20), full);
    }
    assert.deepEqual(resize([5, 5, 9, 9], 50, 10, 1), [0, 0, 49, 9]);
    // Custom
    assert.deepEqual(resize([5, 5, 25, 15], 50, 40), [5, 5, 25, 15]);
    assert.deepEqual(resize([5, 5, 25, 15], 10, 12), [5, 5, 9, 11]);
    assert.deepEqual(resize([20, 10, 25, 15], 10, 5), [9, 4, 9, 4]);
    assert.deepEqual(resize([5, 5, 25, 15], 30, 20), [5, 5, 25, 15]);
  });
  it('can add frames', function () {
    // Create a new sprite.
    let sprite = Yy.populate(
      {
        name: 'my_sprite',
      },
      'sprites',
    );
    const frames = [
      // One without any info yet
      {},
      // One with a frameGuid
      {
        name: crypto.randomUUID(),
      },
    ];
    // Add some frames
    for (const [i, frame] of frames.entries()) {
      sprite.frames.push(frame as any);
      sprite = Yy.populate(sprite, 'sprites');
      if (frame.name) {
        assert.equal(sprite.frames[i].name, frame.name);
      }
      const keyframes = sprite.sequence.tracks[0].keyframes.Keyframes;
      assert.equal(keyframes.length, i + 1);
      expectFramesToMatchKeyframes(sprite);
    }
  });
  it('can delete a frame', function () {
    const initialFrames = [{}, {}, {}];
    let sprite = Yy.populate(
      {
        name: 'my_sprite',
        frames: initialFrames as any,
      },
      'sprites',
    );
    expectEqualLengths(sprite.frames, initialFrames);
    expectFramesToMatchKeyframes(sprite);
    // Delete each frame in turn starting from the end
    for (let i = sprite.frames.length - 1; i >= 0; i--) {
      sprite.frames.splice(i, 1);
      sprite = Yy.populate(sprite, 'sprites');
      assert.equal(sprite.frames.length, i);
      expectFramesToMatchKeyframes(sprite);
    }
  });
});
