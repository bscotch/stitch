import { convertIndexedToRgb, decode } from 'fast-png';
import fs from 'node:fs/promises';

/** A box of pixels, with inclusive bounds */
export interface PixelBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The bounds of a PNG image's opaque pixels: those whose alpha is more than
 * `alphaTolerance` (out of 255, like GameMaker's collision mask tolerance).
 * Images without an alpha channel are entirely opaque. Returns `undefined`
 * if no pixel is opaque.
 */
export async function getOpaqueBounds(
  file: string,
  alphaTolerance = 0,
): Promise<PixelBox | undefined> {
  const png = decode(await fs.readFile(file));
  let { data, channels } = png;
  if (png.palette) {
    data = convertIndexedToRgb(png);
    channels = png.palette[0].length;
  }
  const { width, height } = png;
  if (channels !== 2 && channels !== 4) {
    return { left: 0, top: 0, right: width - 1, bottom: height - 1 };
  }
  // 16-bit images have alpha out of 65535
  const scale = png.palette || png.depth !== 16 ? 1 : 257;
  const threshold = alphaTolerance * scale;
  const alpha = channels - 1;
  let box: PixelBox | undefined;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * channels + alpha] <= threshold) continue;
      if (!box) {
        box = { left: x, top: y, right: x, bottom: y };
        continue;
      }
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.bottom = y;
    }
  }
  return box;
}
