import { pointable } from '@bscotch/utility';
import type { SpriteOrigin, YySprite } from './YySprite.ts';
import { getYyResourceId, type PartialDeep } from './utility.ts';

/** `SpriteBoundingBoxMode.FullImage` (not imported, since that'd be circular) */
const fullImageMode = 1;

export function ensureTrackKeyFrames(
  sprite: PartialDeep<YySprite>,
) {
  const spriteId = getYyResourceId('sprites', sprite.name!);
  const frames = sprite.frames;
  const spritePointable = pointable(sprite);
  if (frames) {
    const keyframes = spritePointable
      .at(['sequence', 'tracks', 0, 'keyframes', 'Keyframes'])
      .set([], {
        createMissing: true,
        noClobber: true,
      }) as any[];
    for (let i = 0; i < frames.length; i++) {
      const frame = pointable(frames).at([i]).set({}, { noClobber: true })!;
      frame.name ||= crypto.randomUUID();
      if (keyframes.length <= i) {
        keyframes.push({} as any);
      }
      const keyframe = keyframes[i]!;
      // Make sure that the Channels value is an object since
      // it uses numeric string indexes (which confuses JSON Pointers)
      const keyframePointable = pointable(keyframe);
      keyframePointable.at('/Channels').set({}, { noClobber: true });
      keyframePointable
        .at(['Channels', '0', 'Id', 'name'])
        .set(frame.name, { noClobber: true, createMissing: true });
      keyframePointable
        .at(['Channels', '0', 'Id', 'path'])
        .set(spriteId.path, { noClobber: true });
    }
  }
  return sprite;
}

/** The fields of a sprite's collision mask. The bounds are inclusive. */
export type SpriteMask = Pick<
  YySprite,
  | 'bboxMode'
  | 'bbox_left'
  | 'bbox_top'
  | 'bbox_right'
  | 'bbox_bottom'
  | 'width'
  | 'height'
>;

/**
 * Change a sprite's size, and update its collision mask accordingly: if it
 * covered the whole frame it still will, and otherwise it's kept within the
 * new frame. Does nothing if the size is the same.
 */
export function resizeSprite(
  sprite: SpriteMask,
  { width, height }: { width: number; height: number },
): void {
  if (sprite.width === width && sprite.height === height) return;
  // (Masks used to be created with bounds one past the frame)
  const wasFull =
    sprite.bboxMode === fullImageMode ||
    (sprite.bbox_left <= 0 &&
      sprite.bbox_top <= 0 &&
      sprite.bbox_right >= sprite.width - 1 &&
      sprite.bbox_bottom >= sprite.height - 1);
  const clamp = (value: number, size: number) =>
    Math.min(Math.max(value, 0), size - 1);
  sprite.bbox_left = wasFull ? 0 : clamp(sprite.bbox_left, width);
  sprite.bbox_top = wasFull ? 0 : clamp(sprite.bbox_top, height);
  sprite.bbox_right = wasFull ? width - 1 : clamp(sprite.bbox_right, width);
  sprite.bbox_bottom = wasFull ? height - 1 : clamp(sprite.bbox_bottom, height);
  sprite.width = width;
  sprite.height = height;
}

/** One of GameMaker's nine origin presets: any `SpriteOrigin` but `Custom` */
export type SpriteOriginPreset = Exclude<
  SpriteOrigin,
  typeof SpriteOrigin.Custom
>;

/**
 * Where GameMaker puts a sprite's origin for one of its origin presets
 * (`yy.origin`), as a position in pixels from the top-left of the sprite's
 * frames. As in GameMaker, the right and bottom presets are one pixel past
 * the frame's last column and row. For example, `BottomCenter` for a 32x48
 * sprite is (16, 48).
 *
 * @param preset The origin preset (`SpriteOrigin.TopLeft` etc.)
 * @param frameSize The size of the sprite's frames, in pixels (e.g. its yy's `width` and `height`)
 * @returns The values for the sprite's `sequence.xorigin` and `sequence.yorigin`
 */
export function spriteOriginPresetPosition(
  preset: SpriteOriginPreset,
  frameSize: { width: number; height: number },
): { x: number; y: number } {
  if (!Number.isInteger(preset) || preset < 0 || preset > 8) {
    throw new Error(`${preset} is not a sprite origin preset`);
  }
  // Presets are numbered left to right, then top to bottom
  const column = preset % 3;
  const row = Math.floor(preset / 3);
  const xs = [0, Math.floor(frameSize.width / 2), frameSize.width];
  const ys = [0, Math.floor(frameSize.height / 2), frameSize.height];
  return { x: xs[column], y: ys[row] };
}
