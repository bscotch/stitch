/**
 * `stitch sprite ...`: change and measure sprites.
 */
import type { PixelBox } from '@bscotch/gamemaker-project';
import type { SpriteOriginPreset } from '@bscotch/yy';
import { cliName } from '../cliName.ts';
import {
  jsonOption,
  printJson,
  projectOption,
  type Command,
} from '../command.ts';
import { CliError, openProject } from '../context.ts';
import { changeProject, projectValue, rel } from './project.ts';

/** The CLI names of GameMaker's origin presets, indexed by their `SpriteOrigin` value */
const presetNames = [
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'middle-center',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

function parsePreset(name: string): SpriteOriginPreset {
  const normalized = name
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/centre/g, 'center');
  const index = presetNames.indexOf(
    normalized === 'center' ? 'middle-center' : normalized,
  );
  if (index === -1) {
    throw new CliError(
      `"${name}" is not an origin preset. Presets: ${presetNames.join(', ')}.`,
    );
  }
  return index as SpriteOriginPreset;
}

function parsePixel(value: string, axis: string): number {
  const number = Number(value);
  if (value.trim() === '' || !Number.isInteger(number)) {
    throw new CliError(
      `The ${axis} position must be a whole number, not "${value}".`,
    );
  }
  return number;
}

/** The union of boxes, or undefined if there are none */
function union(boxes: (PixelBox | undefined)[]): PixelBox | undefined {
  let result: PixelBox | undefined;
  for (const box of boxes) {
    if (!box) continue;
    result = result
      ? {
          left: Math.min(result.left, box.left),
          top: Math.min(result.top, box.top),
          right: Math.max(result.right, box.right),
          bottom: Math.max(result.bottom, box.bottom),
        }
      : { ...box };
  }
  return result;
}

function originName(origin: number): string {
  return presetNames[origin] ?? 'custom';
}

const setOrigin: Command = {
  name: 'sprite set-origin',
  args: '<sprite> [<x> <y>]',
  summary:
    "Set a sprite's origin, to a position or to one of GameMaker's presets.",
  description: `Positions are in pixels from the frame's top left, and can be outside the frame. For a negative position, put \`--\` (after any options) before the positions: \`${cliName} sprite set-origin sp_bat -- -4 8\`. Presets are at the same places as in GameMaker: the right and bottom ones are one past the last pixel (so bottom-center is (floor(width/2), height)). See \`${cliName} sprite bounds\` to find where a sprite's opaque pixels are.`,
  options: {
    preset: {
      type: 'string',
      placeholder: '<preset>',
      description: `A preset instead of a position: ${presetNames.join(', ')} (\`center\` and \`centre\` work too).`,
    },
    ...jsonOption,
    ...projectOption,
  },
  examples: [
    `${cliName} sprite set-origin sp_player --preset bottom-center`,
    `${cliName} sprite set-origin sp_player 16 45`,
  ],
  async run({ positionals, values }) {
    const [sprite, x, y, ...extra] = positionals;
    if (!sprite) throw new CliError('Give the sprite.');
    const preset = values.preset as string | undefined;
    if (preset ? x !== undefined : y === undefined || extra.length) {
      throw new CliError(
        'Give either an x and y position, or a preset with --preset.',
      );
    }
    const origin = preset
      ? parsePreset(preset)
      : { x: parsePixel(x, 'x'), y: parsePixel(y, 'y') };
    await changeProject(values, async (project) => {
      await project.setSpriteOrigin(sprite, origin);
      const yy = project.requireAsset(sprite, 'sprites').yy;
      const result = {
        x: yy.sequence.xorigin,
        y: yy.sequence.yorigin,
        preset: originName(yy.origin),
      };
      if (values.json) printJson({ sprite: yy.name, ...result });
      else console.log(`${result.x} ${result.y} (${result.preset})`);
    });
  },
};

const bounds: Command = {
  name: 'sprite bounds',
  args: '<sprite>',
  summary:
    "Print the bounds of the opaque pixels in each of a sprite's frames, and in all of them.",
  description:
    'Bounds are inclusive pixel positions from the frame\'s top left, so `bottom` is the lowest opaque row (e.g. where the feet are). Pixels are opaque if their alpha is above the tolerance. Frames without opaque pixels are listed as "transparent".',
  options: {
    tolerance: {
      type: 'string',
      placeholder: '<0-254>',
      description:
        'Pixels with at most this alpha (out of 255) count as transparent. Default: 0.',
    },
    ...jsonOption,
    ...projectOption,
  },
  examples: [`${cliName} sprite bounds sp_player`],
  async run({ positionals, values }) {
    const [sprite] = positionals;
    if (!sprite) throw new CliError('Give the sprite.');
    const tolerance =
      values.tolerance === undefined ? 0 : Number(values.tolerance);
    if (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 254) {
      throw new CliError(
        `--tolerance must be a whole number from 0 to 254, not "${values.tolerance}".`,
      );
    }
    const project = await openProject(projectValue(values));
    const asset = project.getAsset(sprite);
    if (!asset?.isKind('sprites')) {
      throw new CliError(`There is no sprite named "${sprite}".`);
    }
    if (asset.isSpineSprite) {
      throw new CliError(
        `${asset.name} is a Spine sprite, which has no frame images.`,
      );
    }
    const frames = await project.getSpriteFrameBounds(asset, tolerance);
    const all = union(frames.map((f) => f.bounds));
    const { yy } = asset;
    const origin = {
      x: yy.sequence.xorigin,
      y: yy.sequence.yorigin,
      preset: originName(yy.origin),
    };
    if (values.json) {
      printJson({
        sprite: asset.name,
        width: yy.width,
        height: yy.height,
        origin,
        frames: frames.map((f, index) => ({
          index,
          frameId: f.frameId,
          file: rel(project, f.file),
          bounds: f.bounds ?? null,
        })),
        bounds: all ?? null,
      });
      return;
    }
    console.log(
      `${asset.name}: ${frames.length} frame${frames.length === 1 ? '' : 's'}, ${yy.width}x${yy.height}, origin ${origin.x} ${origin.y} (${origin.preset})`,
    );
    const rows = [
      ['frame', 'left', 'top', 'right', 'bottom'],
      ...frames.map((f, i) => row(String(i), f.bounds)),
    ];
    if (frames.length > 1) rows.push(row('all', all));
    const widths = rows[0].map((_, c) =>
      Math.max(...rows.map((r) => r[c]?.length ?? 0)),
    );
    for (const r of rows) {
      console.log(
        r
          .map((cell, c) =>
            c === r.length - 1 ? cell : cell.padEnd(widths[c]),
          )
          .join('  '),
      );
    }
  },
};

function row(label: string, box: PixelBox | undefined): string[] {
  if (!box) return [label, 'transparent'];
  return [label, ...[box.left, box.top, box.right, box.bottom].map(String)];
}

export const spriteCommands: Command[] = [setOrigin, bounds];
