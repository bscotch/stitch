/**
 * Summarizing an Igor run: whether it succeeded, and its errors with the
 * project files and lines they're at.
 */
import type { GameMakerProject } from '@bscotch/gamemaker-project';
import { getPlatformLayer, type OsName } from '../platform/index.ts';
import { IgorLocationResolver } from './locations.ts';
import type { IgorCodeLocation, IgorHookError } from './logs.ts';
import type { IgorResult } from './run.ts';

export interface LocatedCodeLocation extends Partial<IgorCodeLocation> {
  /** `file:line` in the project, if it could be found */
  location?: string;
}

/** A summary of an Igor run, as plain data (e.g. for JSON output) */
export interface IgorRunReport {
  /**
   * No errors, and the game (for `Run`) started and exited with code 0, or
   * was stopped
   */
  success: boolean;
  command: string;
  target: string;
  compiler: string;
  runtime: string;
  /** Igor's exit code */
  exitCode: number | null;
  gameExitCode?: number;
  timedOut?: boolean;
  stopped?: boolean;
  /** For `Run`, whether the game started (unknown on macOS) */
  gameStarted?: boolean;
  /** Hooks (compiler batch files) that failed, which stops the build */
  hookErrors: IgorHookError[];
  /** Exceptions Igor itself threw (it sometimes fails this way; try again) */
  igorErrors: string[];
  compileErrors: (LocatedCodeLocation & { message: string })[];
  runtimeErrors: {
    message: string;
    event?: string;
    object?: string;
    /** Innermost first */
    stack: LocatedCodeLocation[];
  }[];
  /** All of Igor's output */
  logFile: string;
}

export interface SummarizeIgorRunOptions {
  /** The project, to find the files and lines that errors are at */
  project?: GameMakerProject;
  /** The OS Igor ran on. @default The current OS */
  os?: OsName;
}

/** Summarize an Igor run, deciding whether it succeeded */
export async function summarizeIgorRun(
  result: IgorResult,
  options: SummarizeIgorRunOptions = {},
): Promise<IgorRunReport> {
  const resolver = options.project
    ? new IgorLocationResolver(options.project)
    : undefined;
  const locate = async (
    location: Partial<IgorCodeLocation>,
  ): Promise<LocatedCodeLocation> => {
    const resolved = await resolver?.resolve(location);
    if (!resolved) return { ...location };
    return {
      ...location,
      location: resolved.line
        ? `${resolved.file}:${resolved.line}`
        : resolved.file,
    };
  };
  const { output, command } = result;
  const compileErrors = await Promise.all(
    output.compileErrors.map(async (e) => ({
      ...(await locate(e)),
      message: e.message,
    })),
  );
  const runtimeErrors = await Promise.all(
    output.runtimeErrors.map(async (e) => ({
      message: e.message,
      event: e.event,
      object: e.object,
      stack: await Promise.all(e.stack.map(locate)),
    })),
  );
  const stopped = result.timedOut || result.aborted;
  const isRun = command.command === 'Run';
  // (On macOS, Igor starts the game with `open`, so its output isn't Igor's)
  const tracksGame = isRun && (options.os ?? getPlatformLayer().os) !== 'mac';
  const gameFailed =
    !!output.gameExitCode || (tracksGame && !output.gameStarted && !stopped);
  return {
    success:
      !output.hookErrors.length &&
      !compileErrors.length &&
      !runtimeErrors.length &&
      !gameFailed &&
      (result.success || stopped),
    command: command.command,
    target: command.target,
    compiler: command.compiler,
    runtime: command.runtime.version,
    exitCode: result.exitCode,
    gameExitCode: output.gameExitCode,
    timedOut: result.timedOut || undefined,
    stopped: result.aborted || undefined,
    gameStarted: tracksGame ? output.gameStarted : undefined,
    hookErrors: output.hookErrors,
    igorErrors: output.igorErrors,
    compileErrors,
    runtimeErrors,
    logFile: result.logFile,
  };
}

/** `file:line`, else the compiled code's name and line */
function where(location: LocatedCodeLocation) {
  return (
    location.location ??
    `${location.frame ?? '?'}${location.line ? ` (line ${location.line})` : ''}`
  );
}

/** Describe a failed hook in a few words, without its output */
export function describeIgorHookError(error: IgorHookError): string {
  return `The ${error.hook} hook failed (exit code ${error.exitCode})`;
}

/**
 * Describe an Igor run for people: its errors (with stack traces), how it
 * ended, and where Igor's log is.
 */
export function formatIgorRunReport(
  report: IgorRunReport,
  options: { gameTimeoutMs?: number } = {},
): string {
  const lines: string[] = [];
  for (const e of report.hookErrors) {
    lines.push(`${describeIgorHookError(e)}:`, `  ${e.script}`);
    for (const line of e.output) lines.push(`    ${line}`);
  }
  if (report.compileErrors.length) {
    lines.push(
      `${report.compileErrors.length} compile error${report.compileErrors.length === 1 ? '' : 's'}:`,
    );
    for (const e of report.compileErrors) {
      lines.push(
        e.frame || e.location
          ? `  ${where(e)}: ${e.message}`
          : `  ${e.message}`,
      );
    }
  }
  for (const e of report.runtimeErrors) {
    const context = [e.event, e.object && `of ${e.object}`]
      .filter(Boolean)
      .join(' ');
    lines.push(`Runtime error${context ? ` in ${context}` : ''}:`);
    for (const line of e.message.split('\n')) lines.push(`  ${line}`);
    for (const frame of e.stack) {
      lines.push(
        `    at ${where(frame)}${frame.source ? `  ${frame.source}` : ''}`,
      );
    }
  }
  for (const error of report.igorErrors) {
    lines.push(`Igor failed with an error of its own (trying again may help):`);
    lines.push(`  ${error}`);
  }
  if (
    report.gameStarted === false &&
    !report.hookErrors.length &&
    !report.compileErrors.length &&
    !report.timedOut &&
    !report.stopped
  ) {
    lines.push("The game didn't start.");
  }
  if (report.timedOut) {
    lines.push(
      options.gameTimeoutMs !== undefined
        ? `Stopped the game after ${options.gameTimeoutMs / 1000}s.`
        : 'Stopped after the timeout.',
    );
  } else if (report.stopped) {
    lines.push('Stopped.');
  }
  if (report.gameExitCode !== undefined) {
    lines.push(`The game exited with code ${report.gameExitCode}.`);
  }
  if (!report.success && !lines.length) {
    lines.push(
      `Igor failed (exit code ${report.exitCode}), without errors Stitch recognizes. See the log.`,
    );
  }
  lines.push(
    `${report.success ? 'Succeeded' : 'Failed'}. Igor's log: ${report.logFile}`,
  );
  return lines.join('\n');
}
