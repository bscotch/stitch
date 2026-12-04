/**
 * A small framework for subcommands (`stitch docs search ...`), built on
 * `node:util`'s `parseArgs`.
 */
import { parseArgs, type ParseArgsOptionDescriptor } from 'node:util';
import { CliError } from './context.ts';

export interface OptionSpec extends ParseArgsOptionDescriptor {
  description: string;
  /** Shown in help, e.g. `<path>` */
  placeholder?: string;
}

export type Options = Record<string, OptionSpec>;

export interface CommandArgs {
  positionals: string[];
  values: Record<string, string | boolean | (string | boolean)[] | undefined>;
}

export interface Command {
  /** Space-separated words, e.g. `docs search` */
  name: string;
  /** e.g. `<words...>` */
  args?: string;
  summary: string;
  /** More details for `--help` */
  description?: string;
  options?: Options;
  examples?: string[];
  /** Returns the exit code (default 0) */
  run(args: CommandArgs): Promise<number | void>;
}

export const projectOption: Options = {
  project: {
    type: 'string',
    short: 'p',
    placeholder: '<path>',
    description:
      'The project: its .yyp file, or a folder in or above it. (Default: the project the working directory is in, or the only one below it.)',
  },
};

export const specOption: Options = {
  spec: {
    type: 'string',
    multiple: true,
    placeholder: '<file>',
    description:
      "A GmlSpec.xml file to use instead of the project runtime's (repeatable).",
  },
};

export const jsonOption: Options = {
  json: { type: 'boolean', description: 'Output JSON.' },
};

const helpOption: Options = {
  help: { type: 'boolean', short: 'h', description: 'Show help.' },
};

function optionLines(options: Options): string[] {
  const rows = Object.entries(options).map(([name, spec]) => {
    const flag = `${spec.short ? `-${spec.short}, ` : '    '}--${name}${spec.type === 'string' ? ` ${spec.placeholder ?? '<value>'}` : ''}`;
    return [flag, spec.description] as const;
  });
  const width = Math.max(...rows.map(([flag]) => flag.length));
  return rows.map(([flag, desc]) => `  ${flag.padEnd(width)}  ${desc}`);
}

export function commandHelp(cli: string, command: Command): string {
  const lines = [
    `Usage: ${cli} ${command.name}${command.args ? ` ${command.args}` : ''}${command.options ? ' [options]' : ''}`,
    '',
    command.summary,
  ];
  if (command.description) lines.push('', command.description);
  lines.push(
    '',
    'Options:',
    ...optionLines({ ...command.options, ...helpOption }),
  );
  if (command.examples?.length) {
    lines.push('', 'Examples:', ...command.examples.map((e) => `  ${e}`));
  }
  return lines.join('\n');
}

export function overallHelp(
  cli: string,
  intro: string,
  commands: Command[],
): string {
  const width = Math.max(...commands.map((c) => c.name.length));
  return [
    intro,
    '',
    `Usage: ${cli} <command> [options]`,
    '',
    'Commands:',
    ...commands.map((c) => `  ${c.name.padEnd(width)}  ${c.summary}`),
    '',
    `Run \`${cli} <command> --help\` for a command's options.`,
  ].join('\n');
}

/** Find the command named by the start of `argv`, preferring longer names */
export function matchCommand(
  commands: Command[],
  argv: string[],
): { command: Command; rest: string[] } | undefined {
  const sorted = [...commands].sort(
    (a, b) => b.name.split(' ').length - a.name.split(' ').length,
  );
  for (const command of sorted) {
    const words = command.name.split(' ');
    if (words.every((w, i) => argv[i] === w)) {
      return { command, rest: argv.slice(words.length) };
    }
  }
  return undefined;
}

/** Run a CLI: parse `argv`, then run the matching command */
export async function runCli(
  cli: string,
  intro: string,
  commands: Command[],
  argv: string[],
): Promise<number> {
  if (!argv.length || ['-h', '--help', 'help'].includes(argv[0])) {
    console.log(overallHelp(cli, intro, commands));
    return argv.length ? 0 : 1;
  }
  const match = matchCommand(commands, argv);
  if (!match) {
    // A group name alone (e.g. `stitch docs`): list its commands
    const group = commands.filter((c) => c.name.startsWith(`${argv[0]} `));
    if (group.length) {
      console.log(overallHelp(cli, intro, group));
      return 1;
    }
    console.error(`Unknown command: ${argv.join(' ')}\n`);
    console.error(overallHelp(cli, intro, commands));
    return 1;
  }
  const { command, rest } = match;
  let parsed: CommandArgs;
  try {
    parsed = parseArgs({
      args: rest,
      options: { ...command.options, ...helpOption },
      allowPositionals: true,
      strict: true,
    });
  } catch (err) {
    console.error(`${(err as Error).message}\n`);
    console.error(commandHelp(cli, command));
    return 1;
  }
  if (parsed.values.help) {
    console.log(commandHelp(cli, command));
    return 0;
  }
  try {
    return (await command.run(parsed)) ?? 0;
  } catch (err) {
    if (err instanceof CliError) {
      console.error(err.message);
      return err.exitCode;
    }
    throw err;
  }
}

/** Write JSON to stdout */
export function printJson(value: unknown) {
  console.log(JSON.stringify(value, null, 2));
}
