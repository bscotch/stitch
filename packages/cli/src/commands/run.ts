/**
 * `stitch build` and `stitch run`: compile a project with Igor (and run it),
 * reporting compile and runtime errors with the files and lines they're at.
 * (The work is done by `@bscotch/stitch-launcher`.)
 */
import { cliName } from '../cliName.ts';
import { GameMakerProject } from '@bscotch/gamemaker-project';
import {
  formatIgorRunReport,
  igorRunOptionSpecs,
  isLauncherError,
  parseIgorRunOptions,
  runIgor,
  summarizeIgorRun,
  writeInstallScript,
  type IgorResult,
  type LauncherLogger,
  type ParsedIgorRunOptions,
} from '@bscotch/stitch-launcher';
import {
  jsonOption,
  printJson,
  projectOption,
  type Command,
  type CommandArgs,
  type Options,
} from '../command.ts';
import { CliError, findProject } from '../context.ts';
import { projectValue } from './project.ts';

/** Exit code for problems with the setup (no runtime, missing tools, ...) */
const setupErrorCode = 2;

const { timeout: timeoutOption, ...buildOptionSpecs } = igorRunOptionSpecs;

const outputOptions: Options = {
  verbose: {
    type: 'boolean',
    description: "Print all of Igor's output.",
  },
  quiet: {
    type: 'boolean',
    short: 'q',
    description: 'Only print the summary at the end.',
  },
  ...jsonOption,
  ...projectOption,
};

const stderrLogger: LauncherLogger = {
  info: () => undefined,
  warn: (...args: unknown[]) => console.error('Warning:', ...args),
  error: (...args: unknown[]) => console.error('Error:', ...args),
};

/** Turn the launcher's errors into ones to report without a stack trace */
async function toCliError(err: unknown): Promise<unknown> {
  if (!isLauncherError(err)) return err;
  if (isLauncherError(err, 'INVALID_OPTION')) return new CliError(err.message);
  let message = err.message;
  if (isLauncherError(err, 'REQUIREMENTS_MISSING') && err.data.installScript) {
    const script = await writeInstallScript(err.data.installScript);
    message += `\nTo install them (using sudo), run: bash '${script}'`;
  }
  return new CliError(message, setupErrorCode);
}

async function runIgorCommand(
  command: 'Compile' | 'Run',
  { values }: CommandArgs,
): Promise<number> {
  const json = !!values.json;
  const quiet = !!values.quiet;
  const verbose = !!values.verbose;
  let options: ParsedIgorRunOptions;
  let project: GameMakerProject;
  try {
    options = parseIgorRunOptions(values, command);
    project = await GameMakerProject.open(
      await findProject(projectValue(values)),
    );
  } catch (err) {
    throw await toCliError(err);
  }

  // Stop Igor and the game on Ctrl-C
  const controller = new AbortController();
  const onInterrupt = () => controller.abort();
  process.once('SIGINT', onInterrupt);
  process.once('SIGTERM', onInterrupt);
  let gameOutput = false;
  let result: IgorResult;
  try {
    result = await runIgor(
      {
        ...options,
        project,
        command,
        verbose,
        signal: controller.signal,
        checkRequirements: true,
        onStart: (prepared) => {
          if (json) return;
          const details = [
            prepared.target,
            prepared.compiler.toUpperCase(),
            prepared.config,
          ].filter(Boolean);
          console.error(
            `${command === 'Run' ? 'Building and running' : 'Building'} ${project.name} (${details.join(', ')}) with runtime ${prepared.runtime.version}...`,
          );
        },
        onLine: (line, stream) => {
          if (line.startsWith('Run_Start')) gameOutput = true;
          if (json || quiet) return;
          if (verbose) {
            (stream === 'stderr' ? console.error : console.log)(line);
          } else if (gameOutput && command === 'Run' && stream === 'stdout') {
            console.log(line);
          }
        },
      },
      { ...project.config.launcher, logger: stderrLogger },
    );
  } catch (err) {
    throw await toCliError(err);
  } finally {
    process.off('SIGINT', onInterrupt);
    process.off('SIGTERM', onInterrupt);
  }

  const report = await summarizeIgorRun(result, { project });
  if (json) printJson(report);
  else {
    if (gameOutput && !quiet) console.log('');
    console.log(
      formatIgorRunReport(report, { gameTimeoutMs: options.gameTimeoutMs }),
    );
  }
  if (result.aborted) return 130;
  return report.success ? 0 : 1;
}

const build: Command = {
  name: 'build',
  summary:
    "Compile the project with GameMaker's Igor, reporting compile errors.",
  description: [
    'Needs an installed GameMaker runtime (GameMaker installs it when it',
    'starts), and for some targets a signed-in GameMaker account.',
    '',
    'Compile errors are printed as `file:line: message`. Exits with 1 if the',
    'build fails, and with 2 if it could not be started (e.g. the runtime',
    'is not installed).',
  ].join('\n'),
  options: { ...buildOptionSpecs, ...outputOptions },
  examples: [`${cliName} build`, `${cliName} build --compiler yyc --json`],
  run: (args) => runIgorCommand('Compile', args),
};

const run: Command = {
  name: 'run',
  summary:
    "Build and run the game with GameMaker's Igor, printing its output and any errors.",
  description: [
    "Prints the game's output while it runs. Waits for the game to exit,",
    'unless --timeout is given. Ctrl-C stops the game.',
    '',
    'At the end, prints compile errors and runtime errors (with their stack',
    'traces) as `file:line`, and the code the game exited with. Exits with 1',
    'if there were errors or the game exited with a non-zero code, and with',
    '2 if the game could not be built (e.g. the runtime is not installed).',
    "Running into the timeout isn't a failure.",
    '',
    'Needs an installed GameMaker runtime (GameMaker installs it when it',
    'starts), and for some targets a signed-in GameMaker account. On Linux',
    'it also needs the Steam runtime, linuxdeploy and appimagetool.',
  ].join('\n'),
  options: {
    timeout: timeoutOption,
    ...buildOptionSpecs,
    ...outputOptions,
  },
  examples: [
    `${cliName} run`,
    `${cliName} run --timeout 30`,
    `${cliName} run --timeout 20 --quiet --json`,
  ],
  run: (args) => runIgorCommand('Run', args),
};

export const runCommands: Command[] = [build, run];
