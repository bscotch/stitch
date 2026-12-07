import type { GameMakerProject } from '@bscotch/gamemaker-project';
import { readFile } from 'node:fs/promises';
import { LauncherError } from '../errors.ts';
import { normalizeVersion } from '../feed.ts';
import { readProjectIdeVersion } from '../openProject.ts';
import {
  resolveOptions,
  type AnyLauncherOptions,
  type ResolvedOptions,
} from '../options.ts';
import { findRuntime, type InstalledRuntime } from '../runtimes.ts';
import { getIdeVersionDetails } from '../versions.ts';

/** A project: its `.yyp` file, or the opened project */
export type IgorProject = string | GameMakerProject;

/** The `.yyp` path of a project */
export function projectYypPath(project: IgorProject): string {
  return typeof project === 'string' ? project : project.yypPath;
}

/** The `runtimeVersion` in a project's `stitch.config.json`, if any */
async function configRuntimeVersion(
  project: IgorProject,
  opts: ResolvedOptions,
): Promise<string | undefined> {
  if (typeof project !== 'string') return project.config.runtimeVersion;
  const p = opts.platform.path;
  try {
    const config = JSON.parse(
      await readFile(p.join(p.dirname(project), 'stitch.config.json'), 'utf8'),
    ) as { runtimeVersion?: unknown };
    return typeof config.runtimeVersion === 'string'
      ? config.runtimeVersion
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Find the installed runtime a project builds with: the `runtimeVersion`
 * option, else the one in its `stitch.config.json`, else the one its
 * GameMaker version uses. Throws a `RUNTIME_NOT_FOUND` error (with the
 * `ideVersion`) if it isn't installed.
 */
export async function findProjectRuntime(
  project: IgorProject,
  options?: AnyLauncherOptions & {
    /** A runtime version to use instead of the project's */
    runtimeVersion?: string;
  },
): Promise<InstalledRuntime> {
  const opts = resolveOptions(options);
  const yypPath = projectYypPath(project);
  let ideVersion: string;
  try {
    ideVersion =
      typeof project === 'string'
        ? await readProjectIdeVersion(yypPath)
        : normalizeVersion(project.ideVersion);
  } catch (cause) {
    throw new LauncherError(
      'IDE_NOT_FOUND',
      `Could not read the GameMaker version from "${yypPath}".`,
      { ideVersion: '' },
      { fix: 'Choose a runtime version to use instead.', cause },
    );
  }
  const { runtimeVersion } = await getIdeVersionDetails(ideVersion, {
    ...opts,
    runtimeVersion:
      options?.runtimeVersion ?? (await configRuntimeVersion(project, opts)),
  });
  const runtime = await findRuntime(runtimeVersion, opts);
  if (!runtime) {
    throw new LauncherError(
      'RUNTIME_NOT_FOUND',
      `GameMaker runtime ${runtimeVersion} (for GameMaker ${ideVersion}) is not installed.`,
      { runtimeVersion, ideVersion },
      {
        fix: 'Open the project in GameMaker once: it installs its runtime when it starts.',
      },
    );
  }
  return runtime;
}
