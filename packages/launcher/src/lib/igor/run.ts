import type { StitchConfig } from '@bscotch/stitch-config';
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { LauncherError } from '../errors.ts';
import { exists } from '../fsUtil.ts';
import {
  resolveOptions,
  type AnyLauncherOptions,
  type ResolvedOptions,
} from '../options.ts';
import { computeGameMakerDirs } from '../paths.ts';
import {
  findRuntime,
  listInstalledRuntimes,
  type InstalledRuntime,
} from '../runtimes.ts';
import {
  assertSystemRequirements,
  igorRequirementGroups,
} from '../requirements.ts';
import { findActiveUserDir } from '../user.ts';
import {
  igorCacheKey,
  useIgorCacheEntry,
  type IgorCacheEntry,
} from './cache.ts';
import type {
  IgorCliOptions,
  IgorCommandName,
  IgorWorker,
} from './cliTypes.ts';
import {
  IgorOutputParser,
  LineSplitter,
  type IgorOutputSummary,
} from './logs.ts';
import {
  buildIgorCommand,
  defaultIgorTarget,
  igorArtifactExtension,
  type IgorCommand,
  type IgorCompiler,
} from './command.ts';
import {
  findProjectRuntime,
  projectConfigNames,
  projectStitchConfig,
  projectYypPath,
  type IgorProject,
} from './projectRuntime.ts';

export interface IgorOptions {
  /** The project: its `.yyp` file, or the opened project */
  project: IgorProject;
  /**
   * An installed runtime, its version, or its dir.
   * @default The project's (see {@link findProjectRuntime})
   */
  runtime?: InstalledRuntime | string;
  /** @default The current OS */
  target?: IgorWorker;
  /** @default "Run" */
  command?: IgorCommandName | (string & {});
  /** @default The `run.compiler` of the project's Stitch config */
  compiler?: IgorCompiler;
  /** @default The `run.config` of the project's Stitch config, if set */
  config?: string;
  /**
   * GameMaker user dir (with the licence and devices files).
   * @default The logged-in user of the runtime's channel, else the logged-out user dir
   */
  userDir?: string;
  /** `--tf`: packaged output file. @default `<projectDir>/<projectName>.<ext>` */
  outputFile?: string;
  ignoreCache?: boolean;
  /** @default true */
  verbose?: boolean;
  /** Any other Igor options. These win over the computed ones. */
  extra?: IgorCliOptions;
}

export type PreparedIgorCommand = IgorCommand & {
  target: IgorWorker;
  command: IgorCommandName | (string & {});
  compiler: IgorCompiler;
  /** The project config that gets built, if one was chosen (else Igor uses `Default`) */
  config?: string;
  runtime: InstalledRuntime;
  cacheEntry: IgorCacheEntry;
};

async function resolveRuntime(
  runtime: InstalledRuntime | string,
  opts: ResolvedOptions,
): Promise<InstalledRuntime> {
  if (typeof runtime !== 'string') return runtime;
  if (/^v?\d+\.\d+\.\d+\.\d+$/.test(runtime.trim())) {
    const found = await findRuntime(runtime, opts);
    if (found) return found;
  } else {
    const dir = opts.platform.path.resolve(runtime);
    const found = (await listInstalledRuntimes(opts)).find(
      (r) => opts.platform.path.resolve(r.directory) === dir,
    );
    if (found) return found;
  }
  throw new LauncherError(
    'RUNTIME_NOT_FOUND',
    `GameMaker runtime "${runtime}" is not installed.`,
    { runtimeVersion: runtime },
    {
      fix: 'Open the project in its GameMaker IDE once, so that the IDE installs its runtime.',
    },
  );
}

/**
 * The project config to build: the given one, else the `run.config` of the
 * project's Stitch config. Throws an `INVALID_OPTION` error if the project
 * doesn't have it (Igor's own failure doesn't say why).
 */
async function resolveProjectConfig(
  igor: IgorOptions,
  stitchConfig: StitchConfig,
): Promise<string | undefined> {
  const config = igor.config ?? stitchConfig.run.config ?? undefined;
  if (!config) return undefined;
  const names = await projectConfigNames(igor.project);
  if (!names) return config;
  const wanted = config.toLowerCase();
  const found = names.find((name) => name.toLowerCase() === wanted);
  if (found) return found;
  const source = igor.config ? '' : " (the Stitch config's run.config)";
  throw new LauncherError(
    'INVALID_OPTION',
    `The project has no config named "${config}"${source}. Its configs: ${names.join(', ')}.`,
    { option: 'config', value: config, allowed: names },
  );
}

/**
 * Resolve everything an Igor command needs: the runtime, the user dir, and
 * the project's Igor cache entry (wiping it on a runtime change and
 * pruning stale entries). Creates the output dirs. Use this to get a
 * command to run elsewhere (e.g. in a terminal); otherwise use
 * {@link runIgor}.
 */
export async function prepareIgorCommand(
  igor: IgorOptions,
  options?: AnyLauncherOptions,
): Promise<PreparedIgorCommand> {
  const opts = resolveOptions(options);
  const p = opts.platform.path;
  const runtime = igor.runtime
    ? await resolveRuntime(igor.runtime, opts)
    : await findProjectRuntime(igor.project, opts);
  const project = p.resolve(projectYypPath(igor.project));
  const target = igor.target ?? defaultIgorTarget(opts.platform.os);
  const command = igor.command ?? 'Run';
  const stitchConfig = await projectStitchConfig(igor.project);
  const compiler = igor.compiler ?? stitchConfig.run.compiler;
  const config = await resolveProjectConfig(igor, stitchConfig);

  let userDir = igor.userDir;
  if (!userDir) {
    const userRoot = computeGameMakerDirs(runtime.programDirName, opts).user;
    const active = await findActiveUserDir(userRoot, p.join);
    if (!active.loggedIn) {
      opts.logger.warn(
        `No GameMaker user is logged in for ${runtime.programDirName}, so Igor will use the logged-out user dir. That works for local VM builds, but other targets may need a login.`,
      );
    }
    userDir = active.dir;
  }

  const cache = await useIgorCacheEntry(project, runtime.version, opts);
  const outputFile =
    igor.outputFile ??
    p.join(
      p.dirname(project),
      `${p.basename(project, p.extname(project))}.${igorArtifactExtension(target, command)}`,
    );
  // Packaging fails at the very end if this dir doesn't exist.
  await mkdir(p.dirname(outputFile), { recursive: true });

  return {
    ...buildIgorCommand({
      os: opts.platform.os,
      path: p,
      igorPath: runtime.igorPath,
      runtimeDir: runtime.directory,
      project,
      target,
      command,
      compiler,
      config,
      userDir,
      cacheDir: cache.cache,
      tempDir: cache.temp,
      outDir: cache.out,
      outputFile,
      ignoreCache: igor.ignoreCache,
      verbose: igor.verbose ?? true,
      extra: igor.extra,
    }),
    target,
    command,
    compiler,
    config,
    runtime,
    cacheEntry: cache.entry,
  };
}

export interface IgorResult {
  /** `null` if Igor was killed by a signal (see `signal`) */
  exitCode: number | null;
  /**
   * The signal that killed Igor (e.g. `SIGABRT` when it crashes), or
   * `null` if it exited on its own.
   */
  signal: NodeJS.Signals | null;
  /** Based on the exit code (for `Run`, it follows the game's exit code) */
  success: boolean;
  stdout: string;
  stderr: string;
  /** stdout and stderr, as written to the log file */
  logFile: string;
  command: PreparedIgorCommand;
  /** Compile errors, runtime errors and the game's exit code, from the output */
  output: IgorOutputSummary;
  /**
   * Whether Igor (and the game) were stopped because `timeoutMs` or
   * `gameTimeoutMs` passed
   */
  timedOut: boolean;
  /** Whether Igor (and the game) were stopped by the `signal` */
  aborted: boolean;
}

export interface RunIgorOptions extends IgorOptions {
  /** Called with the command once it's ready, just before Igor starts */
  onStart?: (command: PreparedIgorCommand) => void;
  onStdout?: (chunk: string) => void;
  onStderr?: (chunk: string) => void;
  /** Called with each line of output (without its line ending) */
  onLine?: (line: string, stream: 'stdout' | 'stderr') => void;
  /** Stops Igor, and the game it started, when aborted */
  signal?: AbortSignal;
  /** Stops Igor, and the game it started, after this long */
  timeoutMs?: number;
  /**
   * Stops Igor and the game once the game has run for this long (counted
   * from when it starts, since building can take a while)
   */
  gameTimeoutMs?: number;
  /**
   * Before running Igor, check that the system packages and tools it needs
   * for this target are installed (Linux), throwing a
   * `REQUIREMENTS_MISSING` error if they aren't.
   */
  checkRequirements?: boolean;
}

/**
 * Run Igor. Success is based on its exit code. (For `Run`, also check the
 * game's exit code and runtime errors in `output`.)
 */
export async function runIgor(
  igor: RunIgorOptions,
  options?: AnyLauncherOptions,
): Promise<IgorResult> {
  const opts = resolveOptions(options);
  if (igor.checkRequirements) {
    await assertSystemRequirements(
      igorRequirementGroups(
        {
          target: igor.target ?? defaultIgorTarget(opts.platform.os),
          command: igor.command ?? 'Run',
          compiler: igor.compiler,
        },
        opts.platform.os,
      ),
      opts,
    );
  }
  const command = await prepareIgorCommand(igor, opts);
  const project = projectYypPath(igor.project);
  igor.signal?.throwIfAborted();
  if (!(await exists(command.cmd))) {
    throw new LauncherError(
      'RUNTIME_NOT_FOUND',
      `Igor was not found at "${command.cmd}".`,
      { runtimeVersion: command.runtime.version },
    );
  }
  const logFile = opts.platform.path.join(
    command.cacheEntry.directory,
    'igor.log',
  );
  const log = createWriteStream(logFile);
  log.write(
    `${command.toShellString(opts.platform.os === 'windows' ? 'powershell' : 'posix')}\n\n`,
  );

  igor.onStart?.(command);
  const stoppable =
    !!igor.signal ||
    igor.timeoutMs !== undefined ||
    igor.gameTimeoutMs !== undefined;
  const isWindows = opts.platform.os === 'windows';
  const parser = new IgorOutputParser();

  return await new Promise((resolve, reject) => {
    const child = spawn(command.cmd, command.args, {
      cwd: command.cwd,
      env: command.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      // Its own process group, so that the game can be stopped along with
      // Igor. (On Windows, `taskkill /T` stops the tree.)
      detached: stoppable && !isWindows,
    });
    let stdout = '';
    let stderr = '';
    /** Describes the timeout that stopped Igor */
    let timedOutAfter: string | undefined;
    let aborted = false;
    let stopping: Promise<void> | undefined;

    const stop = () => {
      stopping ??= stopTree(child.pid, project, opts).catch((err) =>
        opts.logger.warn(`Could not stop Igor: ${err}`),
      );
    };
    const startTimer = (ms: number, what = '') =>
      setTimeout(() => {
        timedOutAfter ??= `${ms}ms${what}`;
        stop();
      }, ms);
    const timer =
      igor.timeoutMs !== undefined ? startTimer(igor.timeoutMs) : undefined;
    let gameTimer: NodeJS.Timeout | undefined;
    let closed = false;
    const onAbort = () => {
      aborted = true;
      stop();
    };
    igor.signal?.addEventListener('abort', onAbort, { once: true });

    const splitters = {
      stdout: new LineSplitter({ keepEmpty: true }),
      stderr: new LineSplitter({ keepEmpty: true }),
    };
    const lines = (stream: 'stdout' | 'stderr', found: string[]) => {
      for (const line of found) {
        parser.push(line);
        if (
          parser.gameStarted &&
          !gameTimer &&
          !closed &&
          igor.gameTimeoutMs !== undefined
        ) {
          gameTimer = startTimer(igor.gameTimeoutMs, ' of running the game');
        }
        igor.onLine?.(line, stream);
      }
    };
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
      log.write(chunk);
      igor.onStdout?.(chunk);
      lines('stdout', splitters.stdout.push(chunk));
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      stderr += chunk;
      log.write(chunk);
      igor.onStderr?.(chunk);
      lines('stderr', splitters.stderr.push(chunk));
    });
    const cleanUp = () => {
      clearTimeout(timer);
      clearTimeout(gameTimer);
      igor.signal?.removeEventListener('abort', onAbort);
    };
    child.once('error', (err) => {
      cleanUp();
      log.end();
      reject(err);
    });
    child.once('close', async (exitCode, signal) => {
      closed = true;
      cleanUp();
      lines('stdout', splitters.stdout.end());
      lines('stderr', splitters.stderr.end());
      await stopping;
      const timedOut = timedOutAfter !== undefined;
      const ending = timedOut
        ? `Stopped after ${timedOutAfter}`
        : aborted
          ? 'Stopped'
          : signal
            ? `Igor was killed by ${signal}`
            : `Igor exited with code ${exitCode}`;
      log.end(`\n${ending}\n`, () =>
        resolve({
          exitCode,
          signal,
          success: exitCode === 0,
          stdout,
          stderr,
          logFile,
          command,
          output: parser.end(),
          timedOut,
          aborted,
        }),
      );
    });
  });
}

/** Stop Igor and everything it started */
async function stopTree(
  pid: number | undefined,
  project: string,
  opts: ResolvedOptions,
) {
  if (pid === undefined) return;
  if (opts.platform.os === 'windows') {
    await opts.platform.killProcess(pid);
    return;
  }
  try {
    // (The negative PID is the process group)
    process.kill(-pid, 'SIGTERM');
  } catch {
    await opts.platform.killProcess(pid);
  }
  // On macOS the game isn't Igor's child
  await stopIgorRunner(project, opts);
}

/**
 * Stop the game that Igor `Run` started for a project, where Igor doesn't
 * own that process. On macOS, Igor launches the game via `open` (the
 * runtime's `YoYo Runner.app` for VM builds, the built `.app` for YYC), so
 * stopping Igor leaves the game running. Only this project's games are
 * stopped, so other projects' games keep running.
 *
 * Returns the PIDs that were signalled. Does nothing (and returns `[]`) on
 * an OS where stopping Igor also stops its game.
 */
export async function stopIgorRunner(
  projectPath: string,
  options?: AnyLauncherOptions,
): Promise<number[]> {
  const opts = resolveOptions(options);
  const { platform } = opts;
  if (!platform.listProjectRunners) return [];
  const p = platform.path;
  const project = p.resolve(projectPath);
  const runners = await platform.listProjectRunners({
    // Igor names the YYC build after the project file
    name: p.basename(project, p.extname(project)),
    igorOutDir: p.join(opts.igorCacheDir, igorCacheKey(project, opts), 'out'),
  });
  const pids = runners.map((proc) => proc.pid);
  for (const pid of pids) await platform.killProcess(pid);
  return pids;
}
