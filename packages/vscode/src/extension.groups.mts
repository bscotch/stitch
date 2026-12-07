import {
  listGroupNames,
  type ApplyGroupAssignmentsOptions,
  type Asset,
} from '@bscotch/gamemaker-project';
import {
  findGroupName,
  groupAssignmentsField,
  groupKinds,
  listGroupAssignments,
  locateGroupAssignment,
  locateJsonProperties,
  normalizeGroupFolder,
  stitchConfigFilename,
  stitchConfigSchema,
  type GroupKind,
} from '@bscotch/stitch-config';
import fs from 'node:fs/promises';
import path from 'node:path';
import vscode from 'vscode';
import { stitchConfig } from './config.mjs';
import type { StitchProject } from './extension.project.mjs';
import type { StitchWorkspace } from './extension.workspace.mjs';
import { registerCommand, showProgress, sortAlphaInsensitive } from './lib.mjs';
import { logger, showErrorMessage } from './log.mjs';
import { GameMakerFolder } from './tree.folder.mjs';

/** How long to collect changed assets before updating their groups */
const autoAssignDelay = 200;

/**
 * Move a project's sprites and sounds into the texture and audio groups
 * assigned by its Stitch config, reporting any that could not be updated.
 * Returns the number of assets changed.
 */
export async function applyGroupAssignments(
  project: StitchProject,
  options?: ApplyGroupAssignmentsOptions,
): Promise<number> {
  const { changed, failed } = await project.gm.applyGroupAssignments(options);
  for (const asset of changed) logger.info('Updated group of', asset.name);
  for (const { asset, error } of failed) {
    logger.error(`Could not update the group of ${asset.name}`, error);
  }
  if (failed.length) {
    void showErrorMessage(
      `Could not update the groups of ${failed.length} asset(s): ${failed
        .slice(0, 5)
        .map((f) => f.asset.name)
        .join(
          ', ',
        )}${failed.length > 5 ? ', ...' : ''}. See the Stitch output for details.`,
    );
  }
  return changed.length;
}

/**
 * Keeps a project's sprites and sounds in their assigned texture and audio
 * groups (if that's enabled in the settings) as they're added, moved, or
 * otherwise changed.
 *
 * Changes to the config don't cause updates, since it may be mid-edit.
 *
 * (New assets created with Stitch are put in their assigned groups when
 * they're created, whether or not this is enabled.)
 */
export class GroupAutoAssigner {
  protected readonly pending = new Set<Asset>();
  protected timer?: NodeJS.Timeout;
  protected readonly unsubscribe: (() => void)[];

  constructor(readonly project: StitchProject) {
    this.unsubscribe = [
      project.gm.on('assetAdded', (asset) => this.add(asset)),
      project.gm.on('assetChanged', (asset, change) => {
        if (change.yy) this.add(asset);
      }),
    ];
  }

  /** Update every asset */
  async updateAll(): Promise<number> {
    if (!this.project.config.groups.autoAssign) return 0;
    return await this.update();
  }

  /** Don't update an asset because of its changes so far */
  ignoreChanges(asset: Asset) {
    this.pending.delete(asset);
  }

  dispose() {
    clearTimeout(this.timer);
    this.pending.clear();
    for (const unsubscribe of this.unsubscribe) unsubscribe();
  }

  protected add(asset: Asset) {
    if (!this.project.config.groups.autoAssign) return;
    if (!asset.isKind('sprites') && !asset.isKind('sounds')) return;
    this.pending.add(asset);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const assets = [...this.pending];
      this.pending.clear();
      // (The setting may have changed in the meantime)
      if (assets.length && this.project.config.groups.autoAssign) {
        void this.update(assets);
      }
    }, autoAssignDelay);
  }

  protected async update(assets?: Asset[]): Promise<number> {
    try {
      return await applyGroupAssignments(this.project, { assets });
    } catch (err) {
      logger.error('Could not update texture and audio groups', err);
      return 0;
    }
  }
}

function configPath(project: StitchProject): string {
  return path.join(project.gm.dir, stitchConfigFilename);
}

/** A project's config, if it's open in an editor */
function findConfigDocument(project: StitchProject) {
  const file = path.normalize(configPath(project));
  return vscode.workspace.textDocuments.find(
    (d) => d.uri.scheme === 'file' && path.normalize(d.uri.fsPath) === file,
  );
}

/**
 * Make sure a project's config is up to date, throwing if it's invalid (in
 * which case the project would act as though it were empty).
 */
async function reloadValidConfig(project: StitchProject) {
  let text: string | undefined;
  try {
    text = await fs.readFile(configPath(project), 'utf8');
  } catch {
    // There is no config
  }
  if (text?.trim()) {
    let problem: string | undefined;
    try {
      const result = stitchConfigSchema.safeParse(JSON.parse(text));
      problem = result.error?.issues
        .map((i) => `${i.path.join('/')}: ${i.message}`)
        .join('; ');
    } catch (err) {
      problem = (err as Error).message;
    }
    if (problem !== undefined) {
      throw new Error(`${stitchConfigFilename} is invalid: ${problem}`);
    }
  }
  await project.reloadConfig();
}

/** Apply all of a project's group assignments because the user asked to */
export async function applyAll(
  project: StitchProject,
  kinds: readonly GroupKind[] = groupKinds,
) {
  try {
    const changed = await showProgress(
      async () => {
        await reloadValidConfig(project);
        return await applyGroupAssignments(project, {
          kinds,
          createGroups: 'all',
        });
      },
      `Updating ${kinds.join(' and ')} groups...`,
    );
    void vscode.window.showInformationMessage(
      changed
        ? `Updated the ${kinds.join('/')} groups of ${changed} asset(s).`
        : `No ${kinds.join('/')} groups needed to be updated.`,
    );
  } catch (err) {
    logger.error(err);
    void showErrorMessage(err as Error);
  }
}

/** Have the user name a new group */
export async function promptForNewGroup(
  kind: GroupKind,
  existingNames: string[],
): Promise<string | undefined> {
  const name = await vscode.window.showInputBox({
    prompt: `Provide a name for the new ${kind} group`,
    validateInput: (value) => {
      value = value.trim();
      if (!value) return 'A name is required.';
      if (/[^\w -]/.test(value)) {
        return 'Group names can only contain letters, numbers, underscores, spaces and dashes.';
      }
      const existing = findGroupName(existingNames, value);
      return existing && `The group "${existing}" already exists.`;
    },
  });
  return name?.trim() || undefined;
}

/**
 * Have the user choose the group assigned to a folder.
 * Returns `null` if the assignment should be removed.
 */
async function chooseGroup(
  project: StitchProject,
  kind: GroupKind,
  folder: string,
): Promise<string | null | undefined> {
  const key = normalizeGroupFolder(folder).toLowerCase();
  const assigned = listGroupAssignments(kind, project.config).find(
    (a) => a.folder.toLowerCase() === key,
  )?.group;
  const names = listGroupNames(project.yyp, kind);
  const current = assigned && (findGroupName(names, assigned) ?? assigned);
  if (current && !names.includes(current)) names.push(current);

  type Item = vscode.QuickPickItem & { action: () => unknown };
  const items: Item[] = names.sort(sortAlphaInsensitive).map((name) => ({
    label: name,
    description: name === current ? 'current' : undefined,
    action: () => name,
  }));
  items.push({
    label: '$(add) New group...',
    action: () => promptForNewGroup(kind, names),
  });
  if (current) {
    items.push({
      label: '$(trash) Remove assignment',
      description: `This folder will no longer be assigned to "${current}"`,
      action: () => null,
    });
  }
  const choice = await vscode.window.showQuickPick(items, {
    title: `Choose the ${kind} group for "${folder}"`,
  });
  return (await choice?.action()) as string | null | undefined;
}

/**
 * Change the group assigned to a folder, then update assets accordingly (or
 * offer to, if automatic assignment is disabled).
 */
async function changeAssignment(
  project: StitchProject,
  kind: GroupKind,
  folder: string,
  /** `null` removes the assignment, and `undefined` cancels */
  getGroup: () => Promise<string | null | undefined>,
) {
  try {
    if (findConfigDocument(project)?.isDirty) {
      throw new Error(
        `${stitchConfigFilename} has unsaved changes. Save or revert them, then try again.`,
      );
    }
    await reloadValidConfig(project);
    const group = await getGroup();
    if (group === undefined) return;
    await project.gm.setGroupAssignment(kind, folder, group ?? undefined);
  } catch (err) {
    logger.error(err);
    void showErrorMessage(err as Error);
    return;
  }
  if (project.config.groups.autoAssign) {
    await applyAll(project, [kind]);
    return;
  }
  // (Not awaited, since the message may stay open)
  void vscode.window
    .showInformationMessage(
      `Updated the ${kind} group assignments in ${stitchConfigFilename}. Existing assets have not been updated, since automatic assignment is disabled.`,
      'Apply Now',
    )
    .then((choice) => (choice ? applyAll(project, [kind]) : undefined));
}

/** Put an asset in its assigned group because the user asked to */
export async function applyToAsset(project: StitchProject, asset: Asset) {
  try {
    await reloadValidConfig(project);
    await applyGroupAssignments(project, { assets: [asset] });
  } catch (err) {
    logger.error(err);
    void showErrorMessage(err as Error);
  }
}

/** Have the user choose the group assigned to a folder in the asset tree */
async function assignFolder(
  kind: GroupKind,
  where: GameMakerFolder | undefined,
) {
  const project = where?.project;
  if (!project || !where?.isFolder) return;
  await changeAssignment(project, kind, where.path, () =>
    chooseGroup(project, kind, where.path),
  );
}

/** Remove a folder's group assignment */
export async function removeAssignment(
  project: StitchProject,
  kind: GroupKind,
  folder: string,
) {
  await changeAssignment(project, kind, folder, () => Promise.resolve(null));
}

/** Open a project's config, with a folder's group assignment selected */
export async function openAssignment(
  project: StitchProject,
  kind: GroupKind,
  folder: string,
) {
  try {
    const document = await vscode.workspace.openTextDocument(
      configPath(project),
    );
    const text = document.getText();
    const found = locateGroupAssignment(text, kind, folder);
    const key = found && text.slice(found.start).match(/^"(?:[^"\\]|\\.)*"/);
    await vscode.window.showTextDocument(document, {
      selection: key
        ? new vscode.Range(
            document.positionAt(found.start),
            document.positionAt(found.start + key[0].length),
          )
        : undefined,
    });
  } catch (err) {
    logger.error(err);
    void showErrorMessage(err as Error);
  }
}

/** Links to apply the group assignments in a Stitch config */
export class StitchConfigLensProvider implements vscode.CodeLensProvider {
  constructor(readonly workspace: StitchWorkspace) {}

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const project = this.findProject(document.uri);
    if (!project) return [];
    const lenses: vscode.CodeLens[] = [];
    for (const { name, start } of locateJsonProperties(document.getText())) {
      const kind = groupKinds.find((k) => groupAssignmentsField(k) === name);
      if (!kind) continue;
      const position = document.positionAt(start);
      lenses.push(
        new vscode.CodeLens(new vscode.Range(position, position), {
          command: 'stitch.groups.applyFromConfig',
          title: '$(check-all) Apply Assignments',
          tooltip: `Save this file, then move ${kind === 'audio' ? 'sounds' : 'sprites'} into their assigned ${kind} groups`,
          arguments: [document.uri, kind],
        }),
      );
    }
    return lenses;
  }

  /** The project that a config file belongs to, if it's loaded */
  protected findProject(uri: vscode.Uri): StitchProject | undefined {
    const file = path.normalize(uri.fsPath);
    return this.workspace.projects.find(
      (p) => path.normalize(configPath(p)) === file,
    );
  }

  /** Save a config, and apply one kind of its assignments */
  async apply(uri: vscode.Uri | undefined, kind: GroupKind | undefined) {
    const project = uri && this.findProject(uri);
    if (!project || !kind) return;
    const document = findConfigDocument(project);
    if (document?.isDirty && !(await document.save())) {
      void showErrorMessage(`Could not save ${stitchConfigFilename}`);
      return;
    }
    await applyAll(project, [kind]);
  }
}

export function registerGroups(
  workspace: StitchWorkspace,
): vscode.Disposable[] {
  const lenses = new StitchConfigLensProvider(workspace);
  return [
    vscode.languages.registerCodeLensProvider(
      { scheme: 'file', pattern: `**/${stitchConfigFilename}` },
      lenses,
    ),
    registerCommand(
      'stitch.groups.apply',
      async (where: GameMakerFolder | undefined) => {
        const project =
          where instanceof GameMakerFolder
            ? where.project
            : await workspace.chooseProject();
        if (project) await applyAll(project);
      },
    ),
    registerCommand(
      'stitch.groups.applyFromConfig',
      async (uri: vscode.Uri | undefined, kind: GroupKind | undefined) =>
        await lenses.apply(uri, kind),
    ),
    registerCommand(
      'stitch.groups.assignTexture',
      async (where: GameMakerFolder | undefined) =>
        await assignFolder('texture', where),
    ),
    registerCommand(
      'stitch.groups.assignAudio',
      async (where: GameMakerFolder | undefined) =>
        await assignFolder('audio', where),
    ),
  ];
}
