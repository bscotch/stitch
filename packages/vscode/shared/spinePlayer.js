// @ts-check
/**
 * The Spine player, which is loaded from a CDN (only when it's needed) since
 * it's large and rarely used. Its version must match the version of Spine that
 * GameMaker uses (4.0), since Spine's exported data only works with the same version.
 *
 * When changing the version (here, and in the webviews' package.json), update the hashes:
 * `curl -s <url> | openssl dgst -sha384 -binary | base64`
 */
const base = 'https://unpkg.com/@esotericsoftware/spine-player@4.0.31/dist';

export const spinePlayer = {
  script: {
    url: `${base}/iife/spine-player.min.js`,
    integrity:
      'sha384-wXpxh1LLEzMN4JEC53SSEaZDI2HawVsucnJvFc2meGDXhq4SmyZ1wxlqL/vzJNMO',
  },
  style: {
    url: `${base}/spine-player.css`,
    integrity:
      'sha384-SAzRnvZaanzeQyV9076wVkiVpz8Ps2uicu0yff7GJdBU2Pr65zYUg5tYbXT8Uzaz',
  },
};
