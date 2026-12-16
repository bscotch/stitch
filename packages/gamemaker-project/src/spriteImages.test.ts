import { encode } from 'fast-png';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { getOpaqueBounds } from './spriteImages.ts';

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gm-sprite-images-'));
after(() => fs.rm(dir, { recursive: true, force: true }));

/**
 * Write a PNG whose pixels have the given alphas (rows of 0-255 values), as
 * RGBA, or at another bit depth or without alpha.
 */
async function writePng(
  name: string,
  alphas: number[][],
  options: { depth?: 8 | 16; alpha?: boolean } = {},
): Promise<string> {
  const { depth = 8, alpha = true } = options;
  const height = alphas.length;
  const width = alphas[0].length;
  const channels = alpha ? 4 : 3;
  const data =
    depth === 16
      ? new Uint16Array(width * height * channels)
      : new Uint8Array(width * height * channels);
  alphas.flat().forEach((a, i) => {
    if (alpha) data[i * channels + 3] = depth === 16 ? a * 257 : a;
  });
  const file = path.join(dir, `${name}.png`);
  await fs.writeFile(file, encode({ width, height, data, depth, channels }));
  return file;
}

const shape = [
  [0, 0, 0, 0],
  [0, 255, 0, 0],
  [0, 10, 255, 0],
  [0, 0, 0, 0],
];

describe('getOpaqueBounds', function () {
  it('finds the bounds of non-transparent pixels', async function () {
    const file = await writePng('rgba', shape);
    assert.deepEqual(await getOpaqueBounds(file), {
      left: 1,
      top: 1,
      right: 2,
      bottom: 2,
    });
  });

  it('ignores pixels at or below the alpha tolerance', async function () {
    const file = await writePng('tolerance', shape);
    assert.deepEqual(await getOpaqueBounds(file, 10), {
      left: 1,
      top: 1,
      right: 2,
      bottom: 2,
    });
    const faint = await writePng('faint', [
      [10, 0],
      [0, 255],
    ]);
    assert.deepEqual(await getOpaqueBounds(faint, 10), {
      left: 1,
      top: 1,
      right: 1,
      bottom: 1,
    });
  });

  it('handles 16-bit images', async function () {
    const file = await writePng('deep', shape, { depth: 16 });
    assert.deepEqual(await getOpaqueBounds(file, 10), {
      left: 1,
      top: 1,
      right: 2,
      bottom: 2,
    });
  });

  it('treats images without alpha as opaque', async function () {
    const file = await writePng('rgb', shape, { alpha: false });
    assert.deepEqual(await getOpaqueBounds(file), {
      left: 0,
      top: 0,
      right: 3,
      bottom: 3,
    });
  });

  it('returns nothing for fully transparent images', async function () {
    const file = await writePng('empty', [
      [0, 0],
      [0, 0],
    ]);
    assert.equal(await getOpaqueBounds(file), undefined);
  });
});
