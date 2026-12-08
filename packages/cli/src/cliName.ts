/**
 * The name this CLI calls itself in help, examples and hints: `stitch`,
 * unless the `STITCH_CLI_NAME` environment variable says otherwise.
 *
 * Tools that bundle their own copy of the CLI (such as a Claude plugin) can
 * run it under another name, so that a global `stitch` install doesn't take
 * over. They set `STITCH_CLI_NAME` to that name, so the commands the CLI
 * suggests run the same copy.
 */
export const cliName = process.env.STITCH_CLI_NAME?.trim() || 'stitch';
