import type { Command } from '../command.ts';
import { checkCommand } from './check.ts';
import { docsCommands } from './docs.ts';
import { formatCommand } from './format.ts';
import { functionsCommand } from './functions.ts';
import { lspCommand } from './lsp.ts';
import { organizeCommands } from './organize.ts';
import { projectCommands } from './project.ts';
import { renameCommand } from './rename.ts';
import { runCommands } from './run.ts';
import { spriteCommands } from './sprite.ts';

/** Every `stitch` command, in the order they're listed in help */
export const commands: Command[] = [
  ...docsCommands,
  checkCommand,
  formatCommand,
  ...projectCommands,
  ...spriteCommands,
  renameCommand,
  ...organizeCommands,
  functionsCommand,
  ...runCommands,
  lspCommand,
];
