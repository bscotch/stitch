/**
 * Finding the GameMaker project to load, and the GmlSpec files describing
 * its runtime's built-in functions.
 */
import { classifyYypPaths } from '@bscotch/gamemaker-project';
import {
  findGmlSpecs as findRuntimeGmlSpecs,
  type LauncherOptions,
} from '@bscotch/stitch-launcher';
import path from 'node:path';
import vscode from 'vscode';
import { stitchConfig } from './config.mjs';
import { logger } from './log.mjs';

/**
 * Find the `.yyp` files of loadable projects in the workspace. Projects can
 * be anywhere in the workspace, not just at its root (#294). Prefabs (unless
 * enabled in the settings) and `.yyp` files nested inside another project's
 * folder are skipped (#291).
 */
export async function findWorkspaceProjects(): Promise<vscode.Uri[]> {
  const found = await vscode.workspace.findFiles('**/*.yyp');
  const { includePrefabs } = stitchConfig.stitch.projects;
  const classified = classifyYypPaths(found.map((uri) => uri.fsPath));
  const loadable = found.filter((_, i) => {
    const kind = classified[i].kind;
    if (kind === 'project') return true;
    if (kind === 'prefab' && includePrefabs) return true;
    logger.info(`Skipping ${kind} .yyp file`, found[i].fsPath);
    return false;
  });

  // Optionally limit to the projects listed in the settings
  const allowed = stitchConfig.allowedProjects.map((p) => p.toLowerCase());
  if (!allowed.length) return loadable;
  const matching = loadable.filter((uri) => {
    const yypName = path.basename(uri.fsPath, '.yyp').toLowerCase();
    const folderName = path.basename(path.dirname(uri.fsPath)).toLowerCase();
    return allowed.includes(yypName) || allowed.includes(folderName);
  });
  return matching.length ? matching : loadable;
}

/**
 * Choose the project to load: the only one, or the one the user picks.
 * (Only one project is loaded at a time.)
 */
export async function chooseWorkspaceProject(): Promise<
  vscode.Uri | undefined
> {
  const yypFiles = await findWorkspaceProjects();
  if (yypFiles.length <= 1) return yypFiles[0];
  const chosen = await vscode.window.showQuickPick(
    yypFiles.map((uri) => ({
      label: path.basename(uri.fsPath),
      description: vscode.workspace.asRelativePath(path.dirname(uri.fsPath)),
      uri,
    })),
    {
      title:
        'Stitch: Multiple GameMaker projects found! Choose a project to load.',
    },
  );
  return chosen?.uri;
}

/**
 * Find the `GmlSpec.xml` files for a project's runtime, in this order:
 *
 * 1. The locations in the `stitch.gameMaker.gmlSpecPaths` setting (#308).
 *    Each can be a `GmlSpec.xml` file, a runtime folder, or a folder of
 *    runtimes (in which case the project's runtime version is used, if it's
 *    there).
 * 2. The project's runtime, wherever GameMaker or Stitch installed it.
 *
 * Returns an empty list if none are found, in which case the language
 * server uses the spec bundled with Stitch.
 */
export async function findGmlSpecs(options: {
  projectDir: string;
  ideVersion: string;
  runtimeVersion?: string;
  /** The Stitch config's `gameMaker.gmlSpecPaths` */
  searchPaths: string[];
  launcher: LauncherOptions;
}): Promise<string[]> {
  const found = await findRuntimeGmlSpecs(
    {
      projectDir: options.projectDir,
      ideVersion: options.ideVersion,
      runtimeVersion: options.runtimeVersion,
      searchPaths: options.searchPaths,
    },
    options.launcher,
  );
  if (found.source === 'searchPaths') {
    logger.info('Using GmlSpec files from settings', found.specs);
  }
  return found.specs;
}
