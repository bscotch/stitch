/**
 * Reading and changing the properties of sprites that can be edited in the
 * sprite editor. (Separate from the editor so that it doesn't need VSCode.)
 */
import {
  SpriteBoundingBoxMode,
  SpriteCollisionKind,
  SpriteOrigin,
  SpritePlaybackSpeedType,
  type YySprite,
} from '@bscotch/yy';
import type { SpriteBounds, SpriteProperties } from '@local-vscode/shared';

/** The collision kinds that can be chosen (others are left to GameMaker) */
const collisionKinds: number[] = [
  SpriteCollisionKind.Rectangle,
  SpriteCollisionKind.RectangleWithRotation,
  SpriteCollisionKind.Ellipse,
  SpriteCollisionKind.Diamond,
];

export function readSpriteProperties(yy: YySprite): SpriteProperties {
  const { sequence } = yy;
  return {
    origin: yy.origin,
    xorigin: sequence.xorigin,
    yorigin: sequence.yorigin,
    playbackSpeed: sequence.playbackSpeed,
    playbackSpeedType: sequence.playbackSpeedType,
    HTile: yy.HTile,
    VTile: yy.VTile,
    For3D: yy.For3D,
    preMultiplyAlpha: yy.preMultiplyAlpha,
    edgeFiltering: yy.edgeFiltering,
    textureGroup: yy.textureGroupId?.name ?? '',
    bboxMode: yy.bboxMode,
    collisionKind: yy.collisionKind,
    bbox: {
      left: yy.bbox_left,
      top: yy.bbox_top,
      right: yy.bbox_right,
      bottom: yy.bbox_bottom,
    },
  };
}

/** The changes that would actually change the sprite */
export function findActualChanges(
  yy: YySprite,
  changes: Partial<SpriteProperties>,
): Partial<SpriteProperties> {
  const current: Record<string, unknown> = { ...readSpriteProperties(yy) };
  const id = (value: unknown) =>
    JSON.stringify(
      value && typeof value === 'object'
        ? Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
        : value,
    );
  const actual: Partial<SpriteProperties> = Object.fromEntries(
    Object.entries(changes).filter(
      ([field, value]) => id(value) !== id(current[field]),
    ),
  );
  // (A changed position is otherwise taken to be a custom one)
  if (
    changes.origin !== undefined &&
    (actual.xorigin !== undefined || actual.yorigin !== undefined)
  ) {
    actual.origin = changes.origin;
  }
  return actual;
}

export interface SpriteChangeContext {
  /** The names of the project's texture groups */
  textureGroups: string[];
  /** Whether the Stitch config assigns the sprite's texture group */
  isAssigned: boolean;
}

/**
 * Change a sprite's yy data. Only the fields that have to do with the given
 * properties are changed.
 *
 * @throws (before changing anything) if any of the changes are invalid
 */
export function applySpriteChanges(
  yy: YySprite,
  changes: Partial<SpriteProperties>,
  { textureGroups, isAssigned }: SpriteChangeContext,
): void {
  for (const [field, value] of Object.entries(changes)) {
    const validate = validators[field as keyof SpriteProperties];
    check(
      Object.hasOwn(validators, field) && validate(value, yy),
      `Invalid value for ${field}: ${JSON.stringify(value)}`,
    );
  }
  const { textureGroup, bboxMode, collisionKind, bbox } = changes;
  if (textureGroup !== undefined) {
    check(
      !isAssigned,
      'Its texture group is assigned by the Stitch config, so it must be changed there.',
    );
    check(
      textureGroups.includes(textureGroup),
      `The project has no texture group named "${textureGroup}".`,
    );
  }

  const { sequence } = yy;
  if (changes.xorigin !== undefined || changes.yorigin !== undefined) {
    sequence.xorigin = changes.xorigin ?? sequence.xorigin;
    sequence.yorigin = changes.yorigin ?? sequence.yorigin;
    // (It's no longer necessarily at the prior preset)
    yy.origin = SpriteOrigin.Custom;
  }
  yy.origin = (changes.origin ?? yy.origin) as SpriteOrigin;
  sequence.playbackSpeed = changes.playbackSpeed ?? sequence.playbackSpeed;
  sequence.playbackSpeedType = (changes.playbackSpeedType ??
    sequence.playbackSpeedType) as SpritePlaybackSpeedType;
  yy.HTile = changes.HTile ?? yy.HTile;
  yy.VTile = changes.VTile ?? yy.VTile;
  yy.For3D = changes.For3D ?? yy.For3D;
  yy.preMultiplyAlpha = changes.preMultiplyAlpha ?? yy.preMultiplyAlpha;
  yy.edgeFiltering = changes.edgeFiltering ?? yy.edgeFiltering;
  if (textureGroup !== undefined) {
    yy.textureGroupId = {
      name: textureGroup,
      path: `texturegroups/${textureGroup}`,
    };
  }
  if (collisionKind !== undefined) {
    yy.collisionKind = collisionKind as SpriteCollisionKind;
  }
  if (bbox) setBounds(yy, bbox);
  if (bboxMode !== undefined) {
    yy.bboxMode = bboxMode as SpriteBoundingBoxMode;
    if (bboxMode === SpriteBoundingBoxMode.FullImage) {
      const { width, height } = yy;
      setBounds(yy, { left: 0, top: 0, right: width - 1, bottom: height - 1 });
    }
  }
}

function setBounds(yy: YySprite, bounds: SpriteBounds) {
  yy.bbox_left = bounds.left;
  yy.bbox_top = bounds.top;
  yy.bbox_right = bounds.right;
  yy.bbox_bottom = bounds.bottom;
}

const isBoolean = (value: unknown) => typeof value === 'boolean';
const isOneOf = (values: Iterable<number>) => (value: unknown) =>
  [...values].includes(value as number);

/** Checks for values that come from a webview */
const validators: Record<
  keyof SpriteProperties,
  (value: unknown, yy: YySprite) => boolean
> = {
  origin: isOneOf(Object.values(SpriteOrigin)),
  xorigin: Number.isInteger,
  yorigin: Number.isInteger,
  playbackSpeed: (value) => Number.isFinite(value) && (value as number) >= 0,
  playbackSpeedType: isOneOf(Object.values(SpritePlaybackSpeedType)),
  HTile: isBoolean,
  VTile: isBoolean,
  For3D: isBoolean,
  preMultiplyAlpha: isBoolean,
  edgeFiltering: isBoolean,
  textureGroup: (value) => typeof value === 'string' && !!value,
  bboxMode: isOneOf(Object.values(SpriteBoundingBoxMode)),
  collisionKind: isOneOf(collisionKinds),
  bbox: (value, { width, height }) => {
    const { left, top, right, bottom } = (value ?? {}) as SpriteBounds;
    return (
      [left, top, right, bottom].every(Number.isInteger) &&
      0 <= left &&
      left <= right &&
      right < width &&
      0 <= top &&
      top <= bottom &&
      bottom < height
    );
  },
};

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
