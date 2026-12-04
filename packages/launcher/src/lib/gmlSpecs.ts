/**
 * @file Find the `GmlSpec.xml` files that describe a GameMaker runtime's
 * built-in functions, variables and constants, so that tools can match
 * the runtime a project actually uses.
 */
import type { Dirent } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { resolveOptions, type AnyLauncherOptions } from './options.ts';
import { findRuntime } from './runtimes.ts';
import { getIdeVersionDetails } from './versions.ts';

export interface FindGmlSpecsOptions {
  /** The project's folder, which relative `searchPaths` are resolved against */
  projectDir?: string;
  /** The project's IDE version (from its yyp), used to look up its paired runtime */
  ideVersion?: string;
  /** The runtime to use, instead of the IDE's paired one */
  runtimeVersion?: string;
  /**
   * Locations to check before the installed runtime. Each can be a
   * `GmlSpec.xml` file, a runtime folder, or a folder of runtimes (in which
   * case the project's runtime version is used, if it's there).
   */
  searchPaths?: string[];
}

export interface FoundGmlSpecs {
  /** `GmlSpec.xml` files, or none if no matching specs were found */
  specs: string[];
  /** Where the specs came from */
  source: 'searchPaths' | 'runtime' | 'none';
  /** The runtime version the specs were looked up for, if known */
  runtimeVersion?: string;
}

/**
 * Find the `GmlSpec.xml` files for a project's runtime, in this order:
 *
 * 1. The `searchPaths`, if any.
 * 2. The project's runtime, wherever GameMaker or Stitch installed it.
 *
 * Returns no specs if none are found, in which case callers should fall
 * back on a bundled spec (e.g. `@bscotch/gml-parser`'s).
 */
export async function findGmlSpecs(
  options: FindGmlSpecsOptions,
  launcherOptions?: AnyLauncherOptions,
): Promise<FoundGmlSpecs> {
  const opts = resolveOptions(launcherOptions);
  let runtimeVersion = options.runtimeVersion || undefined;
  let lookedUp = false;
  const getRuntimeVersion = async () => {
    if (runtimeVersion || lookedUp || !options.ideVersion) {
      return runtimeVersion;
    }
    lookedUp = true;
    try {
      runtimeVersion = (
        await getIdeVersionDetails(options.ideVersion, launcherOptions)
      ).runtimeVersion;
    } catch (err) {
      opts.logger.warn(
        `Could not look up the runtime for GameMaker v${options.ideVersion}: ${(err as Error).message}`,
      );
    }
    return runtimeVersion;
  };

  // Configured locations
  const configured: string[] = [];
  for (const entry of options.searchPaths ?? []) {
    if (!entry) continue;
    const location = path.resolve(options.projectDir ?? '.', entry);
    if (await isFile(location)) {
      configured.push(location);
      continue;
    }
    // A folder of runtimes?
    const version = await getRuntimeVersion();
    const inRuntime = version
      ? await findSpecFiles(path.join(location, `runtime-${version}`))
      : [];
    configured.push(
      ...(inRuntime.length ? inRuntime : await findSpecFiles(location)),
    );
  }
  if (configured.length) {
    return {
      specs: configured,
      source: 'searchPaths',
      runtimeVersion: await getRuntimeVersion(),
    };
  }

  // The installed runtime
  const version = await getRuntimeVersion();
  if (!version) return { specs: [], source: 'none' };
  const runtime = await findRuntime(version, launcherOptions).catch((err) => {
    opts.logger.warn(
      `Could not look up installed runtimes: ${(err as Error).message}`,
    );
    return undefined;
  });
  if (!runtime) {
    opts.logger.warn(`Runtime ${version} is not installed.`);
    return { specs: [], source: 'none', runtimeVersion: version };
  }
  const specs = await findSpecFiles(runtime.directory);
  if (!specs.length) {
    opts.logger.warn(`No GmlSpec.xml files found in ${runtime.directory}`);
  }
  return {
    specs,
    source: specs.length ? 'runtime' : 'none',
    runtimeVersion: version,
  };
}

async function isFile(file: string) {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/** Find `GmlSpec.xml` files in a folder, up to a few levels deep */
export async function findSpecFiles(
  dir: string,
  maxDepth = 3,
): Promise<string[]> {
  const found: string[] = [];
  const visit = async (current: string, depth: number) => {
    let entries: Dirent[];
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    // (Sorted, so results don't depend on the file system's order)
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isFile() && entry.name.toLowerCase() === 'gmlspec.xml') {
        found.push(full);
      } else if (entry.isDirectory() && depth < maxDepth) {
        await visit(full, depth + 1);
      }
    }
  };
  await visit(dir, 0);
  return found;
}
