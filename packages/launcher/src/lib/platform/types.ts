import type { Platform } from '@bscotch/gamemaker-releases';
import type { PlatformPath } from 'node:path';

export type OsName = 'windows' | 'mac' | 'linux';

/**
 * The parts of the environment that path computations depend on.
 * Injectable so that paths for every OS can be computed (and tested)
 * on any machine.
 */
export interface PlatformEnv {
  homedir: string;
  env: Record<string, string | undefined>;
  /** Node's `os.arch()` value, e.g. "x64" or "arm64" */
  arch: string;
}

/** The special folders that GameMaker's macros are built from */
export interface SpecialFolders {
  /** `${CommonApplicationData}`, the parent of GameMaker's system dirs */
  commonApplicationData: string;
  /** `${ApplicationData}`, the parent of GameMaker's user dirs */
  applicationData: string;
}

/** Where the important parts of a cached IDE are */
export interface IdeLayout {
  programDirName: string;
  /** The executable to run to open a project */
  executable: string;
  /** The working directory to run the executable in */
  cwd: string;
  /** The `matching.runtime` file listing the paired runtime version */
  matchingRuntime: string;
  /** The help-docs keywords file used by the parser */
  helpKeywords: string;
}

export interface RunningProcess {
  pid: number;
  executable: string;
}

/** A game process, with its full command line */
export interface RunnerProcess extends RunningProcess {
  /** The executable and its arguments, as `ps` shows them */
  command: string;
}

/** What identifies the game processes that Igor `Run` starts for a project */
export interface ProjectRunnerInfo {
  /** The project's name (its `.yyp` file name without the extension) */
  name: string;
  /** The project's Igor output dir (`--of`'s dir), where VM builds go */
  igorOutDir: string;
}

/** Output of a child process */
export interface ExecResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/**
 * For OSes whose installers are unpacked with a user-installed 7-Zip
 * (Windows):
 * how to find a suitable one.
 */
export interface SevenZipSupport {
  /** The 7-Zip format needed to unpack this OS's installers */
  readonly format: 'Nsis';
  /** The OS-specific command to install a full 7-Zip build */
  readonly installCommand: string;
  /** Executable names to look for on the PATH */
  readonly names: string[];
  /** 7-Zip locations to try after the override and the PATH */
  candidates(env: PlatformEnv): Promise<string[]>;
}

/**
 * Everything that differs between operating systems. One implementation
 * per OS; see `getPlatformLayer`.
 */
export interface PlatformLayer {
  readonly os: OsName;
  /** This OS's key in the releases feed's `downloads` */
  readonly feedPlatform: Platform;
  /**
   * Set when this OS's installers need 7-Zip to unpack them. Otherwise
   * the launcher unpacks them itself.
   */
  readonly sevenZip?: SevenZipSupport;
  readonly pathDelimiter: string;
  /** Path functions for this OS (so paths can be computed cross-platform) */
  readonly path: PlatformPath;

  specialFolders(env: PlatformEnv): SpecialFolders;
  defaultIgorCacheDir(env: PlatformEnv): string;
  defaultDownloadsDir(env: PlatformEnv): Promise<string>;
  /** Candidate Igor paths inside a runtime dir, best first */
  igorCandidates(runtimeDir: string, arch: string): string[];

  /**
   * Find the IDE inside a cached `gamemaker-<version>` dir.
   * Returns `undefined` if it doesn't look like an IDE dir.
   */
  resolveIdeLayout(
    ideDir: string,
    arch: string,
  ): Promise<IdeLayout | undefined>;
  /**
   * Unpack an official installer into `destDir` (which exists and is
   * empty). `toolPath` is the external unpacker's path, given when this
   * OS needs one (see `sevenZip`).
   */
  unpackInstaller(
    installer: string,
    destDir: string,
    toolPath?: string,
  ): Promise<void>;
  /** Throw if the installer isn't validly signed by YoYo Games */
  verifyInstaller(installer: string): Promise<void>;
  /** Whether the runtime prerequisites the IDE needs are present (Windows: VC++) */
  checkVcRuntime?(): Promise<boolean>;
  /**
   * Make sure a GameMaker system dir exists and is shared the way the
   * official installer would set it up.
   */
  ensureSystemDir(dir: string): Promise<{ created: boolean; hint?: string }>;
  /** Processes currently running the given executable */
  listProcesses(executable: string): Promise<RunningProcess[]>;
  /**
   * Running game processes that Igor `Run` started for a project (VM or
   * YYC). Only implemented where Igor doesn't own the game process
   * (macOS, where it's launched via `open`).
   */
  listProjectRunners?(project: ProjectRunnerInfo): Promise<RunnerProcess[]>;
  killProcess(pid: number): Promise<void>;
}
