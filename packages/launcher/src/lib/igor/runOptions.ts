/**
 * The options people choose when building or running a project with Igor
 * (e.g. on a command line), and turning their values into
 * {@link RunIgorOptions}.
 */
import { igorCompilers, type IgorCompiler } from '@bscotch/stitch-config';
import { LauncherError } from '../errors.ts';
import {
  igorCommands,
  igorWorkers,
  type IgorCommandName,
  type IgorWorker,
} from './cliTypes.ts';
import type { RunIgorOptions } from './run.ts';

/**
 * Describes an option, in a form `node:util`'s `parseArgs` accepts (all of
 * them take a string value)
 */
export interface IgorRunOptionSpec {
  type: 'string';
  /** Shown in help, e.g. `<platform>` */
  placeholder: string;
  description: string;
}

export { igorCompilers };

/** The options for building and running a project, by name */
export const igorRunOptionSpecs = {
  target: {
    type: 'string',
    placeholder: '<platform>',
    description: `The platform to build for (default: this computer's). One of: ${igorWorkers.join(', ')}.`,
  },
  compiler: {
    type: 'string',
    placeholder: `<${igorCompilers.join('|')}>`,
    description:
      "Compile to bytecode (vm) or C++ (yyc). (Default: the Stitch config's run.compiler.)",
  },
  config: {
    type: 'string',
    placeholder: '<name>',
    description:
      "The project config to use (default: the Stitch config's run.config, else Default).",
  },
  runtime: {
    type: 'string',
    placeholder: '<version>',
    description:
      "The runtime version to use (default: the Stitch config's runtimeVersion, else the one the project's GameMaker version uses).",
  },
  timeout: {
    type: 'string',
    placeholder: '<seconds>',
    description:
      'Stop the game after it has run for this many seconds. (Default: wait for it to exit.)',
  },
} as const satisfies Record<string, IgorRunOptionSpec>;

export type IgorRunOptionName = keyof typeof igorRunOptionSpecs;

/** The options that {@link parseIgorRunOptions} sets */
export type ParsedIgorRunOptions = Pick<
  RunIgorOptions,
  'target' | 'compiler' | 'config' | 'runtime' | 'gameTimeoutMs'
>;

function invalid(
  option: IgorRunOptionName,
  value: unknown,
  message: string,
  allowed?: readonly string[],
): never {
  throw new LauncherError('INVALID_OPTION', message, {
    option,
    value,
    allowed,
  });
}

/**
 * Validate the values of {@link igorRunOptionSpecs} (as strings, the way a
 * command line gives them; missing ones are left out), turning them into
 * options for `runIgor`. Throws an `INVALID_OPTION` error for invalid
 * values. If `command` is given, also checks that the target has it.
 */
export function parseIgorRunOptions(
  values: Partial<Record<IgorRunOptionName, unknown>>,
  command?: IgorCommandName | (string & {}),
): ParsedIgorRunOptions {
  const parsed: ParsedIgorRunOptions = {};
  const text = (name: IgorRunOptionName) => {
    const value = values[name];
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !value.trim()) {
      invalid(name, value, `--${name} needs a value.`);
    }
    return value.trim();
  };

  const target = text('target');
  if (target !== undefined) {
    if (!(igorWorkers as readonly string[]).includes(target)) {
      invalid(
        'target',
        target,
        `Unknown target "${target}". Use one of: ${igorWorkers.join(', ')}.`,
        igorWorkers,
      );
    }
    parsed.target = target as IgorWorker;
    if (
      command &&
      !(igorCommands[parsed.target] as readonly string[]).includes(command)
    ) {
      throw new LauncherError(
        'IGOR_COMMAND_UNSUPPORTED',
        `Igor can't ${command} for ${target}.`,
        { target, command },
      );
    }
  }

  const compiler = text('compiler')?.toLowerCase();
  if (compiler !== undefined) {
    if (!(igorCompilers as readonly string[]).includes(compiler)) {
      invalid(
        'compiler',
        compiler,
        `Unknown compiler "${compiler}". Use one of: ${igorCompilers.join(', ')}.`,
        igorCompilers,
      );
    }
    parsed.compiler = compiler as IgorCompiler;
  }

  const config = text('config');
  if (config !== undefined) parsed.config = config;
  const runtime = text('runtime');
  if (runtime !== undefined) parsed.runtime = runtime;

  const timeout = text('timeout');
  if (timeout !== undefined) {
    const seconds = Number(timeout);
    if (!Number.isFinite(seconds) || seconds <= 0) {
      invalid(
        'timeout',
        timeout,
        `--timeout must be a number of seconds, not "${timeout}".`,
      );
    }
    parsed.gameTimeoutMs = seconds * 1000;
  }
  return parsed;
}
