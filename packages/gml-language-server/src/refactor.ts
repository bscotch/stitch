/**
 * Changes to a project that keep its code consistent: renaming assets and
 * symbols along with every reference to them.
 *
 * Unlike the editor features, these write to the project's files (through
 * its `GameMakerProject`), so they're for clients without an editor
 * to apply edits for them (e.g. the CLI).
 */
import type { SymbolEntry, TextEdit } from '@bscotch/gml-parser';
import path from 'node:path';
import { RenameError } from './features.ts';
import type { ProjectSession } from './session.ts';

export interface RenameOptions {
  /** Work out the changes without making them */
  dryRun?: boolean;
}

export interface RenameResult {
  /** The edits to code (with project-relative paths, as before any rename) */
  edits: TextEdit[];
  /** For assets: the asset's folder, before and after (project-relative) */
  folder?: { from: string; to: string };
}

const toPosix = (p: string) => p.split(path.sep).join('/');

/**
 * Rename an asset, its files, every yy file that refers to it, and every
 * reference to it in code, all at once. Throws a {@link RenameError} if it
 * can't be renamed.
 */
export async function renameAsset(
  session: ProjectSession,
  name: string,
  newName: string,
  options: RenameOptions = {},
): Promise<RenameResult> {
  const project = session.project;
  const asset = project.getAsset(name);
  if (!asset) throw new RenameError(`There is no asset named "${name}".`);
  const edits = asRenameError(() =>
    session.queries.assetRenameEdits(asset.name, newName),
  );
  const folder = {
    from: toPosix(path.relative(project.dir, asset.dir)),
    to: toPosix(
      path.relative(project.dir, path.join(path.dirname(asset.dir), newName)),
    ),
  };
  if (!options.dryRun) {
    await project.renameAsset(asset, newName, { fileEdits: edits });
  }
  return { edits, folder };
}

/**
 * Rename a symbol declared in code (a function, macro, enum, variable, ...)
 * and every reference to it. Throws a {@link RenameError} if it can't be
 * renamed.
 */
export async function renameSymbol(
  session: ProjectSession,
  symbol: SymbolEntry,
  newName: string,
  options: RenameOptions = {},
): Promise<RenameResult> {
  const edits = asRenameError(() =>
    session.queries.symbolRenameEdits(symbol, newName),
  );
  if (!options.dryRun) await session.project.editFiles(edits);
  return { edits };
}

function asRenameError<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    throw new RenameError((err as Error).message);
  }
}
