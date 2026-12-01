import {
  deleteSpriteSourceFiles,
  SpriteDest,
  type SpriteSourceMatch,
  type SpriteSourceSearch,
} from '@bscotch/sprite-source';
import path from 'node:path';
import vscode from 'vscode';
import type { StitchProject } from './extension.project.mjs';
import { logger, showErrorMessage } from './log.mjs';

const keepSources = 'Keep Sources';
const deleteSources = 'Delete Sources';
const deletePermanently = 'Delete Permanently';

/** How many folders to list in each part of the confirmation */
const maxListed = 10;

let importLock: Promise<unknown> = Promise.resolve();

/**
 * Wait for any ongoing sprite import, and prevent others until `fn` is done.
 * (Not reentrant!)
 */
export function withImportLock<T>(fn: () => Promise<T>): Promise<T> {
  const result = importLock.then(fn);
  importLock = result.catch(() => undefined);
  return result;
}

/** Find the folders that a project's sprites are imported from */
export async function findSpriteSources(
  project: StitchProject,
  spriteNames: string[],
): Promise<SpriteSourceSearch> {
  try {
    const search = await SpriteDest.findSources(
      project.yypPath.absolute,
      spriteNames,
    );
    for (const issue of search.issues) logger.error(issue);
    for (const { spriteName, dir, reason } of search.skipped) {
      logger.info(
        `Not a deletable source of ${spriteName}: ${dir} (${reason})`,
      );
    }
    if (search.issues.length) {
      void vscode.window.showWarningMessage(
        `Some sprite sources could not be searched, so they will be left alone: ${search.issues
          .map((issue) => issue.message)
          .join(', ')}`,
      );
    }
    return search;
  } catch (err) {
    logger.error('Could not search sprite sources', err);
    void vscode.window.showWarningMessage(
      `Sprite sources could not be searched, so they will be left alone: ${(err as Error).message}`,
    );
    return { matches: [], skipped: [], issues: [err as Error] };
  }
}

/**
 * If there are any sources, ask if they should be deleted.
 * @param action What happens to the sprites
 * @returns `undefined` if the user cancelled.
 */
export async function promptToDeleteSources(
  searches: SpriteSourceSearch[],
  action: 'deleted' | 'renamed',
): Promise<boolean | undefined> {
  const matches = searches.flatMap((s) => s.matches);
  const skipped = searches.flatMap((s) => s.skipped);
  if (!matches.length) return false;
  const paragraphs = [
    list(matches.map((m) => path.normalize(m.dir))),
    `If kept, these can be imported again as the ${action} sprites. If deleted, the images (and Spine files) in them go to the trash where possible. Other files, subfolders, and staging folders are left alone.`,
  ];
  if (skipped.length) {
    paragraphs.push(
      `These will not be deleted:\n${list(
        skipped.map((s) => `${path.normalize(s.dir)}: ${s.reason}`),
      )}`,
    );
  }
  const choice = await vscode.window.showWarningMessage(
    `Also delete ${folders(matches.length)} that the ${action} sprites are imported from?`,
    { modal: true, detail: paragraphs.join('\n\n') },
    // (The first is the default)
    keepSources,
    deleteSources,
  );
  return choice && choice === deleteSources;
}

/**
 * Make a change to a project, and then (if that worked) delete sprite sources.
 * Sprites can't be imported in between.
 * @param sources What the user confirmed the deletion of
 */
export async function changeAndDeleteSources<T>(
  project: StitchProject,
  sources: SpriteSourceMatch[],
  change: () => Promise<T>,
): Promise<T> {
  if (!sources.length) return await change();
  return await withImportLock(async () => {
    const result = await change();
    // (The change has been made, so problems with sources are only reported)
    await trashSources(project, sources).catch(reportError);
    return result;
  });
}

async function trashSources(
  project: StitchProject,
  confirmed: SpriteSourceMatch[],
) {
  const failed: SpriteSourceMatch[] = [];
  for (const match of await refresh(project, confirmed)) {
    const targets = match.isWholeFolder ? [match.dir] : match.files;
    try {
      for (const target of targets) {
        await vscode.workspace.fs.delete(vscode.Uri.file(target), {
          recursive: match.isWholeFolder,
          useTrash: true,
        });
        logger.info(`Moved sprite source to the trash: ${target}`);
      }
    } catch (err) {
      logger.warn(`Could not move ${match.dir} to the trash`, err);
      failed.push(match);
    }
  }
  if (failed.length) {
    // (Not awaited, since imports are blocked for now)
    void offerPermanentDeletion(project, failed).catch(reportError);
  }
}

async function offerPermanentDeletion(
  project: StitchProject,
  failed: SpriteSourceMatch[],
) {
  const choice = await vscode.window.showWarningMessage(
    `Could not move ${folders(failed.length)} to the trash: ${failed
      .slice(0, maxListed)
      .map((m) => path.normalize(m.dir))
      .join(', ')}${failed.length > maxListed ? ', ...' : ''}`,
    deletePermanently,
  );
  if (choice !== deletePermanently) return;
  await withImportLock(async () => {
    for (const match of await refresh(project, failed)) {
      try {
        await deleteSpriteSourceFiles(match);
        logger.info(`Permanently deleted sprite source: ${match.dir}`);
      } catch (err) {
        reportError(err);
      }
    }
  });
}

/**
 * Get what's currently in source folders, leaving out those that aren't
 * sources anymore.
 */
async function refresh(
  project: StitchProject,
  confirmed: SpriteSourceMatch[],
): Promise<SpriteSourceMatch[]> {
  const dirs = new Set(confirmed.map((m) => m.dir));
  const { matches } = await findSpriteSources(project, [
    ...new Set(confirmed.map((m) => m.spriteName)),
  ]);
  return matches.filter((m) => dirs.has(m.dir));
}

function reportError(err: unknown) {
  logger.error(err);
  void showErrorMessage(err as Error);
}

function folders(count: number): string {
  return count === 1 ? 'the folder' : `${count} folders`;
}

function list(items: string[]): string {
  const lines = items.slice(0, maxListed);
  if (items.length > maxListed) {
    lines.push(`and ${items.length - maxListed} more`);
  }
  return lines.join('\n');
}
