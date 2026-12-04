/**
 * Finding the project a command works on, and the `GmlSpec.xml` files that
 * describe its runtime's built-ins.
 */
import { GameMakerProject, resolveProject } from '@bscotch/gamemaker-project';
import {
  fallbackGmlSpecPath,
  readGmlSpec,
  type GmlSpec,
} from '@bscotch/gml-parser';
import {
  findGmlSpecs,
  readProjectIdeVersion,
  type LauncherLogger,
} from '@bscotch/stitch-launcher';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Extra places to look for `GmlSpec.xml` files: a list of spec files,
 * runtime folders, or folders of runtimes, separated like `PATH`. (The same
 * as the VS Code extension's `stitch.gameMaker.gmlSpecPaths` setting.)
 */
export const specPathsEnvVar = 'STITCH_GML_SPEC_PATHS';

export interface ProjectOptions {
  /** A `.yyp` file, or a path in or above a project (default: the working directory) */
  project?: string;
}

export interface SpecOptions extends ProjectOptions {
  /** `GmlSpec.xml` files to use, instead of finding the project's */
  spec?: string[];
}

/** An error to report without a stack trace */
export class CliError extends Error {
  readonly exitCode: number;
  constructor(message: string, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}

/** Find the `.yyp` of the project to use. Throws a `CliError` if there isn't one. */
export async function findProject(options: ProjectOptions): Promise<string> {
  try {
    return await resolveProject(options.project ?? process.cwd());
  } catch (err) {
    throw new CliError(
      `${(err as Error).message}\nRun this in a project folder, or choose one with --project <path>.`,
    );
  }
}

/** Find the project, or `undefined` if there isn't exactly one */
export async function tryFindProject(
  options: ProjectOptions,
): Promise<string | undefined> {
  return await resolveProject(options.project ?? process.cwd()).catch(
    () => undefined,
  );
}

export async function openProject(
  options: ProjectOptions,
): Promise<GameMakerProject> {
  return await GameMakerProject.open(await findProject(options));
}

const quietLogger: LauncherLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

async function readRuntimeVersion(
  projectDir: string,
): Promise<string | undefined> {
  try {
    const config = JSON.parse(
      await fs.readFile(path.join(projectDir, 'stitch.config.json'), 'utf8'),
    ) as { runtimeVersion?: unknown };
    return typeof config.runtimeVersion === 'string'
      ? config.runtimeVersion
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The `GmlSpec.xml` files for a project's runtime (if it's installed), or
 * in the locations listed in the `STITCH_GML_SPEC_PATHS` environment
 * variable. Returns none if none are found.
 */
export async function findProjectSpecs(
  yypPath: string,
  logger: LauncherLogger = quietLogger,
): Promise<string[]> {
  const projectDir = path.dirname(yypPath);
  const [ideVersion, runtimeVersion] = await Promise.all([
    readProjectIdeVersion(yypPath).catch(() => undefined),
    readRuntimeVersion(projectDir),
  ]);
  const searchPaths = (process.env[specPathsEnvVar] ?? '')
    .split(path.delimiter)
    .filter(Boolean);
  const found = await findGmlSpecs(
    { projectDir, ideVersion, runtimeVersion, searchPaths },
    { logger },
  );
  return found.specs;
}

export interface LoadedSpecs {
  specs: GmlSpec[];
  /** The files they were read from */
  files: string[];
  /** Describes where they came from, for people */
  source: string;
}

/**
 * Load the specs to use: the ones given, else the project's runtime's (if
 * there's a project), else the one bundled with Stitch.
 */
export async function loadSpecs(options: SpecOptions): Promise<LoadedSpecs> {
  const bundled = fileURLToPath(fallbackGmlSpecPath);
  let files = options.spec?.map((s) => path.resolve(s)) ?? [];
  let source =
    files.length === 1 && path.relative(files[0], bundled) === ''
      ? 'the GmlSpec bundled with Stitch'
      : `the GmlSpec files ${files.map((f) => path.basename(path.dirname(f))).join(', ')}`;
  let yyp: string | undefined;
  if (!files.length) {
    yyp = await tryFindProject(options);
    if (yyp) {
      files = await findProjectSpecs(yyp);
      source = `the GmlSpec files of ${path.basename(yyp)}'s runtime`;
    }
  }
  if (!files.length) {
    files = [bundled];
    source = yyp
      ? `the GmlSpec bundled with Stitch (${path.basename(yyp)}'s runtime wasn't found)`
      : 'the GmlSpec bundled with Stitch';
  }
  const specs = await Promise.all(files.map((f) => readGmlSpec(f)));
  const runtime = specs.find((s) => s.runtime)?.runtime;
  if (runtime) source += ` (runtime ${runtime})`;
  return { specs, files, source };
}
