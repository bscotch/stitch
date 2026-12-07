import type { GameMakerProject } from '@bscotch/gamemaker-project';
import { loadStitchConfig, type StitchConfig } from '@bscotch/stitch-config';
import { Yy } from '@bscotch/yy';
import path from 'node:path';
import { LauncherError } from '../errors.ts';
import { normalizeVersion } from '../feed.ts';
import { readProjectIdeVersion } from '../openProject.ts';
import { resolveOptions, type AnyLauncherOptions } from '../options.ts';
import { findRuntime, type InstalledRuntime } from '../runtimes.ts';
import { getIdeVersionDetails } from '../versions.ts';

/** A project: its `.yyp` file, or the opened project */
export type IgorProject = string | GameMakerProject;

/** The `.yyp` path of a project */
export function projectYypPath(project: IgorProject): string {
  return typeof project === 'string' ? project : project.yypPath;
}

/**
 * The Stitch config that applies to a project. For a `.yyp` path, the
 * config files are read (problems with them are ignored: an opened project
 * reports those).
 */
export async function projectStitchConfig(
  project: IgorProject,
): Promise<StitchConfig> {
  if (typeof project !== 'string') return project.config;
  const { config } = await loadStitchConfig({
    projectDir: path.dirname(path.resolve(project)),
  });
  return config;
}

/**
 * The names of a project's build configs, or `undefined` if they can't be
 * read from its `.yyp` file.
 */
export async function projectConfigNames(
  project: IgorProject,
): Promise<string[] | undefined> {
  if (typeof project !== 'string') return project.configs;
  try {
    const yyp = (await Yy.read(project)) as { configs?: unknown };
    const names: string[] = [];
    const visit = (config: unknown) => {
      if (!config || typeof config !== 'object') return;
      const { name, children } = config as {
        name?: unknown;
        children?: unknown;
      };
      if (typeof name === 'string') names.push(name);
      if (Array.isArray(children)) children.forEach(visit);
    };
    visit(yyp.configs);
    return names.length ? names : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Find the installed runtime a project builds with: the `runtimeVersion`
 * option, else the one in its Stitch config, else the one its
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
      options?.runtimeVersion ??
      (await projectStitchConfig(project)).runtimeVersion,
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
