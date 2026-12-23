/**
 * Reading Igor's output: splitting it into lines, and finding compile
 * errors, runtime errors (with their stack traces) and the game's exit code.
 * See `samples/igor-output/` for real output.
 */
import { StringDecoder } from 'node:string_decoder';

//#region Lines

export interface LineSplitterOptions {
  /** Keep empty lines. @default false */
  keepEmpty?: boolean;
}

/**
 * Splits a stream into its lines, including those split across chunks.
 * Removes `\r` line endings and NUL characters (which GameMaker's Linux
 * runner writes).
 */
export class LineSplitter {
  protected readonly decoder = new StringDecoder('utf8');
  /** The pieces of the line that hasn't ended yet */
  protected partial: string[] = [];
  readonly keepEmpty: boolean;

  constructor(options: LineSplitterOptions = {}) {
    this.keepEmpty = options.keepEmpty ?? false;
  }

  /** Get the lines completed by this chunk */
  push(data: Buffer | string): string[] {
    const text = typeof data === 'string' ? data : this.decoder.write(data);
    const lines = text.split('\n');
    const last = lines.pop()!;
    if (lines.length) {
      lines[0] = this.partial.join('') + lines[0];
      this.partial = [];
    }
    if (last) this.partial.push(last);
    return this.clean(lines);
  }

  /** Get whatever is left, once the stream has ended */
  end(): string[] {
    const line = this.partial.join('') + this.decoder.end();
    this.partial = [];
    return line ? this.clean([line]) : [];
  }

  protected clean(lines: string[]): string[] {
    const cleaned = lines.map(cleanLine);
    return this.keepEmpty ? cleaned : cleaned.filter(Boolean);
  }
}

function cleanLine(line: string) {
  line = line.replaceAll('\0', '');
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

//#endregion

//#region Names of compiled code

/** A name from a log (of something global, or a frame of a stack trace) */
export interface LogReference {
  /** The GameMaker kind (e.g. `Object`), for stack frames */
  kind?: string;
  /** The name of the thing, joined to other names by `_` (depending on the kind) */
  name: string;
  /** Whether this is a script asset, rather than one of its functions */
  isScriptAsset: boolean;
  /**
   * For functions inside of others (e.g. methods and anonymous functions),
   * the function's own name
   */
  inner?: string;
}

/**
 * Parse something that was linked in a log: an identifier, or the name of compiled code:
 *
 * - `gml_Object_<object>_<event>`
 * - `gml_Script_<function>`, for global functions
 * - `gml_GlobalScript_<script>`, for code outside of a script's functions
 * - `gml_Script_<inner>@<...>@<container>`, for functions inside of others. The last one is
 *   where the code is: either the name of a script asset, or e.g. `gml_Object_<object>_<event>`.
 *   (`inner` can be `anon@<offset>`)
 * - `gml_Script_anon_<container>_<offset>_<container>`, as above for older GameMaker versions
 * - `gml_Room_<room>_Create`, and the like
 */
export function parseLogReference(text: string): LogReference {
  if (!text.startsWith('gml_')) return { name: text, isScriptAsset: false };
  const at = text.indexOf('@');
  const container = text.slice(text.lastIndexOf('@') + 1);
  const frame = container
    .slice(Math.max(0, container.lastIndexOf('gml_')))
    .match(/^gml_([A-Za-z]+)_(.+)$/);
  const kind = frame?.[1];
  const inner =
    at > 0 ? text.slice(0, at).replace(/^gml_[A-Za-z]+_/, '') : undefined;
  return {
    kind: kind ?? 'Script',
    name: frame?.[2] ?? container,
    isScriptAsset: !frame || kind === 'GlobalScript',
    ...(inner && inner !== 'anon' ? { inner } : {}),
  };
}

/**
 * Get the ways to split a name into an asset's name and whatever follows it,
 * starting with the longest name.
 */
export function* splitAssetName(
  name: string,
): Generator<[asset: string, rest: string]> {
  yield [name, ''];
  for (let i = name.lastIndexOf('_'); i > 0; i = name.lastIndexOf('_', i - 1)) {
    yield [name.slice(0, i), name.slice(i + 1)];
  }
}

//#endregion

//#region Errors

/** A line of a stack trace, or where a compile error is */
export interface IgorCodeLocation {
  /** The name of the compiled code, e.g. `gml_Object_o_player_Step_0` */
  frame: string;
  /** 1-based (as GameMaker reports it, which can be off for anonymous functions) */
  line?: number;
  /** The line of code, if the log includes it */
  source?: string;
}

export interface IgorCompileError extends Partial<IgorCodeLocation> {
  message: string;
}

export interface IgorRuntimeError {
  message: string;
  /** The event, e.g. `Create Event` or `Step Event0` */
  event?: string;
  /** The object whose event it was */
  object?: string;
  /** Innermost first */
  stack: IgorCodeLocation[];
}

/**
 * A failed hook: one of GameMaker's "compiler batch files", which are
 * scripts in the project's (or an extension's) folder that Igor runs at
 * certain points. Igor stops when one exits with a non-zero code.
 */
export interface IgorHookError {
  /** The hook's name, e.g. `pre_project_step` */
  hook: string;
  /** The path to the script */
  script: string;
  exitCode: number;
  /**
   * The last lines before the failure. Igor only says where a hook's output
   * starts when it's verbose, so these can include some of Igor's own.
   */
  output: string[];
}

export interface IgorOutputSummary {
  hookErrors: IgorHookError[];
  compileErrors: IgorCompileError[];
  /** Exceptions Igor itself threw (e.g. `System.ArgumentException: ...`) */
  igorErrors: string[];
  runtimeErrors: IgorRuntimeError[];
  /** Whether the game started (`Run_Start`) */
  gameStarted: boolean;
  /**
   * The game's exit code: from `game_end(code)`, or the status the game's
   * process exited with. (Igor's own exit code doesn't always follow it.)
   */
  gameExitCode?: number;
}

const compileErrorPattern =
  /^(?:\w+ )?Error : (?:(gml_[\w@]+)\((\d+)\) : )?(.+)$/;
const frameLinePattern =
  /^\s*(?:at )?(gml_[\w@]+) \(line (-?\d+)\)(?: - (.*))?$/;
// (Older runtimes split the header over lines: `ERROR in`, `action number 1`,
// `of Create Event`, `for object o_a:`)
const runtimeErrorStartPattern = /^(?:ERROR!!! :: #+|(?:FATAL )?ERROR in\b)/;
const errorEventPattern = /^of\s+(.+?)(?: for object (\S+):)?$/;
const errorObjectPattern = /^for object (\S+):$/;
const separatorPattern = /^#{20,}$/;
const hookScript = String.raw`((?:pre|post|remote)_[a-z]+(?:_step)?)\.(?:sh|bat)`;
const hookErrorPattern = new RegExp(
  String.raw`^"?(.*[\\/]${hookScript})"?\s+exited with non-zero status \((-?\d+)\)\s*$`,
);
/**
 * The last thing Igor logs before running a hook: the script itself (only
 * when verbose), or otherwise the end of some step of the build
 */
const beforeHookPattern = new RegExp(
  String.raw`^(?:"?(?:/|[A-Za-z]:|\\\\).*[\\/]${hookScript}"?\s*$|Setting up the Asset compiler|\[Compile\] Run asset compiler|Stats : GMA :|Igor complete\.)`,
);
/** How many lines of a failed hook's output to keep */
const maxHookOutputLines = 20;

/**
 * Finds the errors in Igor's output, a line at a time, so that they can be
 * reported as they happen.
 */
export class IgorOutputParser {
  readonly hookErrors: IgorHookError[] = [];
  readonly compileErrors: IgorCompileError[] = [];
  readonly igorErrors: string[] = [];
  readonly runtimeErrors: IgorRuntimeError[] = [];
  gameStarted = false;
  gameExitCode: number | undefined;

  /** The latest lines, in case they're from a hook that's about to fail */
  protected hookOutput: string[] = [];

  protected current:
    | {
        error: IgorRuntimeError;
        message: string[];
        top?: IgorCodeLocation;
        state: 'message' | 'stack';
      }
    | undefined;

  /**
   * Parse a line. Returns a runtime error if this line finished one.
   */
  push(line: string): IgorRuntimeError | undefined {
    line = cleanLine(line);
    let finished: IgorRuntimeError | undefined;
    if (this.current) {
      finished = this.continueError(line);
      // (A line that ends an error is also read as a line of its own)
      if (this.current) return;
    }
    // (Hooks only run before the game does)
    if (!this.gameStarted && this.hookError(line)) return finished;
    if (runtimeErrorStartPattern.test(line)) {
      this.current = {
        error: { message: '', stack: [] },
        message: [],
        state: 'message',
      };
    } else if (line.startsWith('Run_Start')) {
      this.gameStarted = true;
    } else {
      const exit =
        line.match(/###game_end###(-?\d+)/) ??
        (this.gameStarted
          ? line.match(/exited with non-zero status \((-?\d+)\)\s*$/)
          : null);
      if (exit) {
        this.gameExitCode ??= Number(exit[1]);
      } else if (!this.gameStarted) {
        const exception = line.match(
          /^(?:Unhandled exception\. )?(System\.[\w.]*Exception: .*)$/,
        );
        if (exception) this.igorErrors.push(exception[1].trim());
        else this.compileError(line);
      }
    }
    return finished;
  }

  /** Returns whether this line says that a hook failed */
  protected hookError(line: string): boolean {
    const match = line.match(hookErrorPattern);
    if (match) {
      this.hookErrors.push({
        hook: match[2],
        script: match[1],
        exitCode: Number(match[3]),
        output: this.hookOutput,
      });
      this.hookOutput = [];
      return true;
    }
    if (beforeHookPattern.test(line)) this.hookOutput = [];
    else if (line.trim()) {
      this.hookOutput.push(line);
      if (this.hookOutput.length > maxHookOutputLines) this.hookOutput.shift();
    }
    return false;
  }

  protected compileError(line: string) {
    const match = line.match(compileErrorPattern);
    if (!match) return;
    this.compileErrors.push({
      message: match[3].trim(),
      ...(match[1]
        ? // (Compile errors' lines are 0-based)
          { frame: match[1], line: Number(match[2]) + 1 }
        : {}),
    });
  }

  /** Finish parsing, returning everything found */
  end(): IgorOutputSummary {
    if (this.current) this.finishError();
    return {
      hookErrors: this.hookErrors,
      compileErrors: this.compileErrors,
      igorErrors: this.igorErrors,
      runtimeErrors: this.runtimeErrors,
      gameStarted: this.gameStarted,
      gameExitCode: this.gameExitCode,
    };
  }

  /** Returns the error, if this line finished it */
  protected continueError(line: string): IgorRuntimeError | undefined {
    const current = this.current!;
    if (current.state === 'message') {
      if (separatorPattern.test(line)) {
        current.state = 'stack';
        return;
      }
      if (/^(?:(?:FATAL )?ERROR in\b|action number \d+)/.test(line)) return;
      const event = line.match(errorEventPattern);
      if (event) {
        current.error.event = event[1];
        if (event[2]) current.error.object = event[2];
        return;
      }
      const object = line.match(errorObjectPattern);
      if (object) {
        current.error.object = object[1];
        return;
      }
      const frame = parseFrame(line);
      if (frame) {
        current.top = frame;
        return;
      }
      if (line.trim()) current.message.push(line.trim());
      return;
    }
    const frame = parseFrame(line);
    if (frame) {
      current.error.stack.push(frame);
      return;
    }
    return this.finishError();
  }

  protected finishError(): IgorRuntimeError {
    const { error, message, top } = this.current!;
    this.current = undefined;
    error.message = message.join('\n');
    if (top) {
      const first = error.stack[0];
      if (!first) error.stack.push(top);
      else if (first.frame === top.frame && first.line === top.line) {
        first.source ??= top.source;
      }
    }
    this.runtimeErrors.push(error);
    return error;
  }
}

function parseFrame(line: string): IgorCodeLocation | undefined {
  const match = line.match(frameLinePattern);
  if (!match) return undefined;
  const source = match[3]?.trim();
  return {
    frame: match[1],
    line: Number(match[2]),
    ...(source ? { source } : {}),
  };
}

/** Find the errors (and the game's exit code) in Igor's output */
export function parseIgorOutput(
  output: string | readonly string[],
): IgorOutputSummary {
  const lines = typeof output === 'string' ? output.split('\n') : output;
  const parser = new IgorOutputParser();
  for (const line of lines) parser.push(line);
  return parser.end();
}

//#endregion
