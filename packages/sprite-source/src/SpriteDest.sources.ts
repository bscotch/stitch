import { existsSafe, pathy, rmSafe, type Pathy } from '@bscotch/pathy';
import fsp from 'node:fs/promises';
import type {
  SpriteDestConfig,
  SpriteDestSource,
} from './SpriteDest.schemas.ts';
import { SpriteDir } from './SpriteDir.ts';
import { SpriteSource } from './SpriteSource.ts';
import { spriteSourceConfigSchema } from './SpriteSource.schemas.ts';
import { retryOptions } from './constants.ts';
import { readdirSafeWithFileTypes } from './safeFs.ts';
import {
  SpriteSourceError,
  getDirs,
  matchesAnyPattern,
  spriteNameFromSource,
} from './utility.ts';

/** A folder that a sprite is imported from */
export interface SpriteSourceMatch {
  /** The sprite's name in the project (as it was searched for) */
  spriteName: string;
  /** The absolute path to the folder */
  dir: string;
  /** The absolute paths of the files in the folder that make it a sprite */
  files: string[];
  /** Whether there is nothing in the folder other than `files` */
  isWholeFolder: boolean;
}

/** A folder that matches a sprite, but must be left alone */
export interface SkippedSpriteSource {
  spriteName: string;
  /** The absolute path to the folder */
  dir: string;
  reason: string;
}

export interface SpriteSourceSearch {
  matches: SpriteSourceMatch[];
  skipped: SkippedSpriteSource[];
  /** Problems that prevented sources from being searched */
  issues: Error[];
}

interface ProtectedDir {
  path: string;
  reason: string;
}

/** Find the folders that sprites are imported from, without changing anything. */
export async function findSpriteSources(
  projectDir: Pathy,
  config: SpriteDestConfig,
  spriteNames: Iterable<string>,
): Promise<SpriteSourceSearch> {
  const names = new Map([...spriteNames].map((n) => [n.toLowerCase(), n]));
  const search: SpriteSourceSearch = { matches: [], skipped: [], issues: [] };
  const sources = config.sources ?? [];
  if (!names.size || !sources.length) return search;

  // Find what must be left alone. This is done up front, since sources can
  // overlap (one's staging folder can be inside of another).
  const protectedDirs: ProtectedDir[] = [];
  const protect = async (dir: Pathy, reason: string) => {
    protectedDirs.push({ path: await comparablePath(dir.absolute), reason });
  };
  await protect(projectDir.join('sprites'), "it is in the project's sprites");
  const searchable: {
    root: Pathy;
    source: SpriteDestSource;
    ignore: string[] | null | undefined;
  }[] = [];
  for (const source of sources) {
    for (const collaborator of source.collaboratorSources ?? []) {
      await protect(
        pathy(collaborator, projectDir),
        "it is in a collaborator's source",
      );
    }
    const root = pathy(source.source, projectDir);
    // (Sources don't necessarily exist on this device)
    if (!(await existsSafe(root, retryOptions))) continue;
    try {
      // (Validated separately, since Pathy causes an unhandled rejection when
      // reading fails, even though the error is caught here)
      const { configFile } = new SpriteSource(root);
      const sourceConfig = spriteSourceConfigSchema.parse(
        await pathy(configFile.absolute).read({
          fallback: {},
          ...retryOptions,
        }),
      );
      for (const stage of sourceConfig.staging ?? []) {
        await protect(pathy(stage.dir, root), 'it is in a staging folder');
      }
      searchable.push({ root, source, ignore: sourceConfig.ignore });
    } catch (err) {
      // Then what's protected is unknown, including for overlapping sources
      search.issues.push(
        new SpriteSourceError(
          `Could not read the config of sprite source "${source.source}"`,
          err,
        ),
      );
      await protect(root, "its source's config could not be read");
    }
  }

  const found = new Set<string>();
  for (const { root, source, ignore } of searchable) {
    try {
      for (const dir of await getDirs(root.absolute)) {
        const spriteName = names.get(
          spriteNameFromSource(dir.relative, source.prefix).toLowerCase(),
        );
        if (
          spriteName === undefined ||
          matchesAnyPattern(dir.relative, source.ignore) ||
          matchesAnyPattern(dir.relative, ignore)
        ) {
          continue;
        }
        const path = await comparablePath(dir.absolute);
        if (found.has(path)) continue;
        const skip = (reason: string) => {
          found.add(path);
          search.skipped.push({ spriteName, dir: dir.absolute, reason });
        };
        let sprite: SpriteDir | undefined;
        try {
          sprite = await SpriteDir.from(dir);
        } catch (err) {
          skip(`it is not a valid sprite (${(err as Error).message})`);
          continue;
        }
        if (!sprite) continue;
        const protector = protectedDirs.find(
          (p) => path === p.path || path.startsWith(`${p.path}/`),
        );
        if (protector) {
          skip(protector.reason);
          continue;
        }
        found.add(path);
        const entries = await readdirSafeWithFileTypes(dir);
        const subfolders = new Set(
          entries.filter((e) => e.isDirectory()).map((e) => e.name),
        );
        const files = sprite.sourceFiles.filter(
          (f) => !subfolders.has(f.basename),
        );
        const fileNames = new Set(files.map((f) => f.basename));
        search.matches.push({
          spriteName,
          dir: dir.absolute,
          files: files.map((f) => f.absolute),
          isWholeFolder: entries.every((e) => fileNames.has(e.name)),
        });
      }
    } catch (err) {
      search.issues.push(
        new SpriteSourceError(
          `Could not search sprite source "${source.source}"`,
          err,
        ),
      );
    }
  }
  return search;
}

/**
 * Permanently delete the files that a sprite is imported from, along with
 * their folder if there's nothing else in it.
 */
export async function deleteSpriteSourceFiles(
  match: SpriteSourceMatch,
): Promise<void> {
  await Promise.all(match.files.map((file) => rmSafe(file)));
  if ((await fsp.readdir(match.dir)).length) return;
  // (Fails if something was just added, rather than deleting that)
  await fsp.rmdir(match.dir);
}

/**
 * The path with symlinks resolved, for checking if one is inside another.
 * Lowercased since the file system may be case-insensitive. (If it isn't,
 * then at worst a folder is needlessly left alone.)
 */
async function comparablePath(path: string): Promise<string> {
  const real = await fsp.realpath(path).catch(() => path);
  return pathy(real).absolute.toLowerCase();
}
