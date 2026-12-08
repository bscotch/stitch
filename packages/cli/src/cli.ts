#!/usr/bin/env node
/**
 * The `stitch` command: tools for GameMaker projects.
 */
import { cliName } from './cliName.ts';
import { runCli } from './command.ts';
import { commands } from './commands/index.ts';

const intro =
  'Stitch: tools for GameMaker projects and GML (GameMaker Language) code.';

process.exitCode = await runCli(
  cliName,
  intro,
  commands,
  process.argv.slice(2),
);
