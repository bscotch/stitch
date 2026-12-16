import {
  findGroupName,
  getDefaultsForNewSound,
  groupKinds,
  isValidSoundName,
  isValidSpriteName,
  listGroupAssignments,
  renameGroupFolderInSource,
  setGroupAssignmentInSource,
  stitchConfigFilename,
  type GroupKind,
} from '@bscotch/stitch-config';
import {
  resizeSprite,
  spriteOriginPresetPosition,
  type SpriteOriginPreset,
  SoundChannel,
  SpriteOrigin,
  SpriteType,
  yyObjectEventSchema,
  yyRoomInstanceLayerSchema,
  yyRoomInstanceSchema,
  yyRoomSchema,
  yypAudioGroupSchema,
  yypTextureGroupSchema,
  yySpriteSchema,
  type YyData,
  type YyObject,
  type YypResourceId,
  type YyRoom,
  type YyRoomInstanceLayer,
  type YySound,
  type YySprite,
} from '@bscotch/yy';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  allRoomLayers,
  instanceLayers,
  type Asset,
  type AssetKind,
  type AssetRef,
} from './asset.ts';
import {
  findAssignmentForYy,
  groupKindOf,
  listGroupNames,
  setGroup,
  type ApplyGroupAssignmentsOptions,
  type ApplyGroupAssignmentsResult,
  type GroupAssignmentStatus,
  type GroupedYy,
  type GroupMismatch,
  type GroupSummary,
} from './groups.ts';
import {
  getEvent,
  getEventFromFilename,
  getEventFromLabel,
  type ObjectEvent,
} from './objectEvents.ts';
import { ProjectState, type GameMakerProjectOptions } from './project.state.ts';
import { getOpaqueBounds, type PixelBox } from './spriteImages.ts';
import { listReferencedPaths, referencesPath, replaceRefs } from './refs.ts';
import { fshDefault, vshDefault } from './shaderDefaults.ts';
import type {
  ParentRef,
  ProjectTransaction,
  TextFileEdit,
} from './transaction.ts';
import {
  assert,
  assertIsValidIdentifier,
  exists,
  findCaseInsensitive,
  folderPathToPosix,
  folderPathToYy,
  GameMakerProjectError,
  getPngSize,
  key,
  listDir,
  listFilesRecursively,
  splitPath,
  toPosix,
} from './util.ts';

/** A replacement of a range of one of the project's text files */
export interface FileEdit extends TextFileEdit {
  /** An absolute path, or a path relative to the project's folder */
  file: string;
}

export interface RenameAssetOptions {
  /**
   * Edits to make to the project's files (e.g. to code that refers to the
   * asset) as part of the rename: if either fails, neither happens. Paths are
   * the files' paths *before* the rename.
   */
  fileEdits?: Iterable<FileEdit>;
}

export interface DeleteAssetResult {
  /**
   * Assets that still reference a deleted asset in a way that couldn't be
   * cleaned up automatically (e.g. a tileset using a deleted sprite).
   */
  danglingReferences: string[];
}

/**
 * A GameMaker project: its assets, folders, and settings, kept in sync with
 * the files on disk.
 *
 * - **Disk is the source of truth.** Every change is made in a transaction
 *   that re-reads the files it changes, so external changes (GameMaker, git)
 *   are never overwritten with stale data.
 * - **Changes are serialized.** Changes made through this class, and the
 *   processing of external changes, happen one at a time, in order.
 * - **Changes are observable.** Use {@link on} to listen for assets being
 *   added, removed or changed — whether by this class or by something else.
 *
 * This class knows nothing about GML semantics. Updating code that refers to
 * a renamed asset is the job of a higher layer.
 */
export class GameMakerProject extends ProjectState {
  /**
   * Load a project.
   * @param yypPathOrDir The path to the yyp file, or to the folder containing it.
   */
  static async open(
    yypPathOrDir: string,
    options: GameMakerProjectOptions = {},
  ): Promise<GameMakerProject> {
    const project = new GameMakerProject(
      await ProjectState.findYyp(yypPathOrDir),
      options,
    );
    await project.load();
    return project;
  }

  // --- Project settings ---

  /**
   * Set the GameMaker IDE version listed in the yyp. (The IDE overwrites
   * this with its own version when it saves the project.)
   */
  async setIdeVersion(version: string): Promise<void> {
    assert(
      /^\d+\.\d+\.\d+\.\d+$/.test(version),
      `Invalid version string: ${version}`,
    );
    await this.transaction(async (tx) => {
      (await tx.yyp()).MetaData.IDEVersion = version;
    });
  }

  /**
   * Make the yyp's "Included Files" list match the files in the `datafiles`
   * folder. Existing entries (and their settings) are kept.
   */
  async syncIncludedFiles(): Promise<void> {
    await this.transaction(async (tx) => {
      const yyp = await tx.yyp();
      const root = path.join(this.dir, 'datafiles');
      const existing = new Map(
        yyp.IncludedFiles.map((f) => [key(`${f.filePath}/${f.name}`), f]),
      );
      yyp.IncludedFiles = (await listFilesRecursively(root)).map((file) => {
        const relative = toPosix(path.relative(this.dir, file));
        const filePath = path.posix.dirname(relative);
        const name = path.posix.basename(relative);
        // Missing fields are filled in by the schema when the yyp is written
        return (
          existing.get(key(relative)) ||
          ({ filePath, name } as (typeof yyp.IncludedFiles)[number])
        );
      });
    });
  }

  // --- Files ---

  /**
   * Replace ranges of the project's text files (e.g. GML code), all or
   * nothing. Edits may give the text they expect to replace
   * ({@link FileEdit.oldText}), so that edits based on outdated
   * information fail instead of corrupting the file.
   * @returns The absolute paths of the files that changed
   */
  async editFiles(edits: Iterable<FileEdit>): Promise<string[]> {
    return await this.transaction((tx) => this.applyFileEdits(tx, edits));
  }

  protected async applyFileEdits(
    tx: ProjectTransaction,
    edits: Iterable<FileEdit>,
  ): Promise<string[]> {
    const byFile = new Map<string, { file: string; edits: FileEdit[] }>();
    for (const edit of edits) {
      const file = path.resolve(this.dir, edit.file);
      const relative = path.relative(this.dir, file);
      assert(
        relative && !relative.startsWith('..') && !path.isAbsolute(relative),
        `"${edit.file}" is not in the project`,
      );
      let entry = byFile.get(key(file));
      if (!entry) byFile.set(key(file), (entry = { file, edits: [] }));
      entry.edits.push(edit);
    }
    const changed: string[] = [];
    for (const { file, edits } of byFile.values()) {
      if (await tx.editText(file, edits)) changed.push(file);
    }
    return changed;
  }

  // --- Folders ---

  /**
   * Create a folder in the asset tree (and any missing parent folders).
   * Returns its POSIX path.
   */
  async createFolder(folder: string | string[]): Promise<string> {
    return await this.transaction(async (tx) => {
      const parent = await tx.ensureFolder(folder);
      return folderPathToPosix(parent.path);
    });
  }

  /** Delete a folder and its subfolders. They must not contain any assets. */
  async deleteFolder(folder: string | string[]): Promise<void> {
    await this.deleteAssets([], { folders: [splitPath(folder).join('/')] });
  }

  /**
   * Rename or move a folder, along with its subfolders and assets. If the
   * new folder already exists, the folders are merged.
   *
   * The Stitch config's texture and audio group assignments for the folder
   * follow it, except that those already set for the new folder are kept.
   */
  async renameFolder(
    from: string | string[],
    to: string | string[],
  ): Promise<{ movedFolders: string[]; movedAssets: Asset[] }> {
    const fromPosix = splitPath(from).join('/');
    const toParts = splitPath(to);
    const toPosixPath = toParts.join('/');
    assert(fromPosix && toPosixPath, 'Cannot rename the root folder');
    assert(
      !isSameOrSubfolder(folderPathToYy(toPosixPath), fromPosix),
      `Cannot move folder "${fromPosix}" into itself`,
    );
    return await this.transaction(async (tx) => {
      const toMove = this.listAssetsInFolder(fromPosix, { recursive: true });
      const yyp = await tx.yyp();
      const movedFolders: string[] = [];
      const fromPrefix = `folders/${fromPosix}/`;
      const toPrefix = `folders/${toPosixPath}/`;
      // Move the subfolders and remove the old folder
      yyp.Folders = yyp.Folders.filter((f) => {
        if (key(f.folderPath) === key(folderPathToYy(fromPosix))) return false;
        if (key(f.folderPath).startsWith(key(fromPrefix))) {
          f.folderPath = toPrefix + f.folderPath.slice(fromPrefix.length);
          movedFolders.push(folderPathToPosix(f.folderPath));
        }
        return true;
      });
      // Dedupe in case of merges
      const seen = new Set<string>();
      yyp.Folders = yyp.Folders.filter((f) => {
        const k = key(f.folderPath);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      const target = await tx.ensureFolder(toParts);
      for (const asset of toMove) {
        const yy = (await tx.yy(asset)) as { parent: ParentRef };
        const current = folderPathToPosix(yy.parent.path);
        if (key(current) === key(fromPosix)) {
          yy.parent = { ...target };
        } else {
          const rest = current.slice(fromPosix.length + 1);
          yy.parent = {
            name: yy.parent.name,
            path: folderPathToYy(`${toPosixPath}/${rest}`),
          };
        }
        tx.stageYy(asset.yyPath, asset.kind, yy as YyData<AssetKind>);
      }
      try {
        await this.editConfig(tx, (text) =>
          renameGroupFolderInSource(
            text,
            fromPosix,
            folderPathToPosix(target.path),
          ),
        );
      } catch (err) {
        // (E.g. the config is invalid, which shouldn't prevent moving things)
        this.emitError(err);
      }
      return { movedFolders, movedAssets: toMove };
    });
  }

  /** Move an asset to a folder (created if it doesn't exist) */
  async moveAsset(asset: AssetRef, folder: string | string[]): Promise<void> {
    const target = this.requireAsset(asset);
    await this.transaction(async (tx) => {
      const yy = (await tx.yy(target)) as { parent: ParentRef };
      yy.parent = await tx.ensureFolder(folder);
      tx.stageYy(target.yyPath, target.kind, yy as YyData<AssetKind>);
    });
  }

  // --- Texture and audio groups ---

  /**
   * List the sprites and sounds that aren't in the texture or audio group
   * assigned to them by the Stitch config. (Assets in folders that have no
   * assigned group can be in any group.)
   */
  listGroupMismatches(
    options?: Pick<ApplyGroupAssignmentsOptions, 'kinds' | 'assets'>,
  ): GroupMismatch[] {
    const mismatches: GroupMismatch[] = [];
    const assets = options?.assets && [...options.assets];
    for (const kind of options?.kinds ?? groupKinds) {
      for (const member of this.listGroupMembers(kind, assets)) {
        const { asset, folder, current, expected } = member;
        if (folder === undefined || expected === undefined) continue;
        if (current === expected) continue;
        mismatches.push({ asset, kind, folder, current, expected });
      }
    }
    return mismatches;
  }

  /**
   * The group that the Stitch config assigns to an asset, and the one that
   * it's actually in. Undefined if the config doesn't assign it any.
   */
  getGroupAssignment(asset: Asset): GroupAssignmentStatus | undefined {
    const kind = groupKindOf(asset.kind);
    if (!kind) return undefined;
    for (const member of this.listGroupMembers(kind, [asset])) {
      const { folder, current, expected } = member;
      if (folder === undefined || expected === undefined) continue;
      return { kind, folder, current, expected };
    }
    return undefined;
  }

  /**
   * List the project's texture or audio groups, along with any that are only
   * referred to by the Stitch config or by assets, and what's in them.
   * Sorted by name.
   */
  listGroups(kind: GroupKind): GroupSummary[] {
    const names = listGroupNames(this._yyp, kind);
    const groups = new Map<string | undefined, GroupSummary>();
    const getGroup = (name: string | undefined) => {
      const existing = name ? findGroupName(names, name) : undefined;
      const exists = existing !== undefined;
      name = existing ?? (name || undefined);
      // (Like existing groups, missing ones can be referred to by any casing)
      const id = exists ? name : name?.toLowerCase();
      let group = groups.get(id);
      if (!group) {
        group = {
          name,
          exists,
          misassigned: [],
          unassigned: [],
          assignments: [],
        };
        groups.set(id, group);
      }
      return group;
    };
    for (const name of names) getGroup(name);

    const assignments = new Map<string, Asset[]>();
    for (const { folder, group } of listGroupAssignments(kind, this.config)) {
      // (If there are duplicates, only the first is used)
      if (assignments.has(key(folder))) continue;
      const assets: Asset[] = [];
      assignments.set(key(folder), assets);
      getGroup(group).assignments.push({ folder, assets });
    }
    for (const member of this.listGroupMembers(kind)) {
      const { asset, folder, current, expected } = member;
      const group = getGroup(current);
      if (folder === undefined || expected === undefined) {
        group.unassigned.push(asset);
      } else if (current === expected) {
        assignments.get(key(folder))!.push(asset);
      } else {
        group.misassigned.push({ asset, kind, folder, current, expected });
      }
    }

    const byName = (a: string, b: string) => key(a).localeCompare(key(b));
    const byAssetName = (a: Asset, b: Asset) => byName(a.name, b.name);
    for (const group of groups.values()) {
      group.misassigned.sort((a, b) => byAssetName(a.asset, b.asset));
      group.unassigned.sort(byAssetName);
      group.assignments.sort((a, b) => byName(a.folder, b.folder));
      for (const { assets } of group.assignments) assets.sort(byAssetName);
    }
    return [...groups.values()].sort((a, b) =>
      byName(a.name ?? '', b.name ?? ''),
    );
  }

  /**
   * The assets that can be in a kind of group, with the group that each is in
   * and (if there's an assignment for it) the one that it should be in.
   */
  protected *listGroupMembers(kind: GroupKind, assets?: Iterable<Asset>) {
    const names = listGroupNames(this._yyp, kind);
    /** (By folder, since there can be many assets in each) */
    const found = new Map<string, ReturnType<typeof findAssignmentForYy>>();
    for (const asset of assets ?? this.assets) {
      if (groupKindOf(asset.kind) !== kind) continue;
      const yy = asset.yy as GroupedYy;
      const parent = yy.parent?.path ?? '';
      if (!found.has(parent)) {
        found.set(parent, findAssignmentForYy(kind, yy, this.config));
      }
      const assignment = found.get(parent);
      yield {
        asset,
        /** The folder of the assignment */
        folder: assignment?.folder,
        current: yy[`${kind}GroupId`]?.name,
        expected:
          assignment &&
          (findGroupName(names, assignment.group) ?? assignment.group),
      };
    }
  }

  /**
   * Move sprites and sounds into the texture and audio groups assigned to
   * them by the Stitch config, creating groups as needed. Assets in folders
   * that have no assigned group are left alone.
   */
  async applyGroupAssignments(
    options: ApplyGroupAssignmentsOptions = {},
  ): Promise<ApplyGroupAssignmentsResult> {
    const result: ApplyGroupAssignmentsResult = { changed: [], failed: [] };
    const scope = {
      kinds: options.kinds ?? groupKinds,
      assets: options.assets && [...options.assets],
    };
    const isMissing = (kind: GroupKind, group: string) =>
      !findGroupName(listGroupNames(this._yyp, kind), group);
    const listMissing = () =>
      options.createGroups !== 'all'
        ? []
        : scope.kinds.flatMap((kind) =>
            listGroupAssignments(kind, this.config)
              .filter((a) => isMissing(kind, a.group))
              .map((a) => ({ kind, group: a.group })),
          );
    if (!this.listGroupMismatches(scope).length && !listMissing().length) {
      return result;
    }
    await this.transaction(async (tx) => {
      for (const { kind, group } of listMissing()) {
        await this.ensureGroup(tx, kind, group);
      }
      // (Listed again, since pending changes have been processed since)
      for (const { asset } of this.listGroupMismatches(scope)) {
        if (this.getAsset(asset) !== asset) continue; // No longer exists
        try {
          const yy = (await tx.yy(asset)) as GroupedYy;
          if (!(await this.assignGroup(tx, asset.kind, yy))) continue;
          tx.stageYy(asset.yyPath, asset.kind, yy as YyData<AssetKind>);
          result.changed.push(asset);
        } catch (err) {
          const error = err instanceof Error ? err : new Error(String(err));
          result.failed.push({ asset, error });
        }
      }
    });
    return result;
  }

  /**
   * Set the group that the Stitch config assigns to assets in a folder (or,
   * without a group, remove that assignment). The group is created if needed.
   *
   * Assets aren't updated: see {@link applyGroupAssignments}.
   */
  async setGroupAssignment(
    kind: GroupKind,
    folder: string | string[],
    group: string | undefined,
  ): Promise<void> {
    const posix = splitPath(folder).join('/');
    await this.transaction(async (tx) => {
      const name = group && (await this.ensureGroup(tx, kind, group));
      await this.editConfig(tx, (text) =>
        setGroupAssignmentInSource(text, kind, posix, name),
      );
    });
  }

  /**
   * Put a sprite or sound in a texture or audio group, which is created if
   * needed. (Doesn't check whether the Stitch config assigns it to another.)
   */
  async setGroup(asset: Asset, group: string): Promise<void> {
    const kind = groupKindOf(asset.kind);
    assert(kind, `"${asset.name}" can't be in a texture or audio group`);
    assert(group, 'The group must have a name');
    await this.transaction(async (tx) => {
      const name = await this.ensureGroup(tx, kind, group);
      const yy = await tx.yy(asset);
      setGroup(kind, yy as GroupedYy, name);
      tx.stageYy(asset.yyPath, asset.kind, yy);
    });
  }

  /**
   * Make sure a texture or audio group exists. Returns its name, which may
   * differ by case if it already existed.
   */
  protected async ensureGroup(
    tx: ProjectTransaction,
    kind: GroupKind,
    group: string,
  ): Promise<string> {
    const existing = findGroupName(
      listGroupNames(await tx.peekYyp(), kind),
      group,
    );
    if (existing) return existing;
    const yyp = await tx.yyp();
    if (kind === 'texture') {
      yyp.TextureGroups.push(yypTextureGroupSchema.parse({ name: group }));
    } else {
      yyp.AudioGroups.push(yypAudioGroupSchema.parse({ name: group }));
    }
    return group;
  }

  /**
   * @internal If the Stitch config assigns a group to an asset, based on the
   * folder in its yy data, set it in that data. Returns whether it changed.
   */
  async assignGroup(
    tx: ProjectTransaction,
    assetKind: AssetKind,
    yy: GroupedYy,
  ): Promise<boolean> {
    const kind = groupKindOf(assetKind);
    if (!kind) return false;
    const assignment = findAssignmentForYy(kind, yy, this.config);
    if (!assignment) return false;
    const name = await this.ensureGroup(tx, kind, assignment.group);
    if (yy[`${kind}GroupId`]?.name === name) return false;
    setGroup(kind, yy, name);
    return true;
  }

  /** Edit the source text of the Stitch config (empty if there is none) */
  protected async editConfig(
    tx: ProjectTransaction,
    edit: (text: string) => string,
  ): Promise<void> {
    const file = path.join(this.dir, stitchConfigFilename);
    const before = (await exists(file))
      ? await fs.readFile(file, 'utf8')
      : undefined;
    let after: string;
    try {
      after = edit(before ?? '');
    } catch (cause) {
      throw new GameMakerProjectError(
        `Could not update the Stitch config: ${cause instanceof Error ? cause.message : cause}`,
        { cause },
      );
    }
    if (after === (before ?? '')) return;
    tx.onRollback(() =>
      before === undefined
        ? fs.rm(file, { force: true })
        : fs.writeFile(file, before),
    );
    await tx.writeFile(file, after);
  }

  // --- Creating assets ---

  /**
   * Create a script.
   * @param assetPath The asset-tree path, ending with the script's name: `my/folder/scr_name`
   */
  async createScript(
    assetPath: string,
    content = '',
  ): Promise<Asset<'scripts'>> {
    const { name, folder } = this.parseNewAssetPath(assetPath);
    return await this.createAsset('scripts', name, async (tx, dir) => {
      await tx.writeFile(path.join(dir, `${name}.gml`), content);
      return { name, parent: await tx.ensureFolder(folder) };
    });
  }

  /**
   * Create an object, with a Create event.
   * @param assetPath The asset-tree path, ending with the object's name.
   */
  async createObject(
    assetPath: string,
    options?: { parent?: AssetRef<'objects'>; sprite?: AssetRef<'sprites'> },
  ): Promise<Asset<'objects'>> {
    const { name, folder } = this.parseNewAssetPath(assetPath);
    const parent = options?.parent
      ? this.requireAsset(options.parent, 'objects')
      : undefined;
    const sprite = options?.sprite
      ? this.requireAsset(options.sprite, 'sprites')
      : undefined;
    return await this.createAsset('objects', name, async (tx, dir) => {
      await tx.writeFile(path.join(dir, 'Create_0.gml'), '');
      return {
        name,
        parent: await tx.ensureFolder(folder),
        eventList: [yyObjectEventSchema.parse({ eventType: 0, eventNum: 0 })],
        parentObjectId: parent ? { ...parent.id } : null,
        spriteId: sprite ? { ...sprite.id } : null,
      } as Partial<YyObject>;
    });
  }

  /**
   * Create a sprite from a PNG image, with its origin in the middle.
   * @param assetPath The asset-tree path, ending with the sprite's name.
   */
  async createSprite(
    assetPath: string,
    fromImage: string,
  ): Promise<Asset<'sprites'>> {
    const { name, folder } = this.parseNewAssetPath(assetPath);
    assert(
      isValidSpriteName(name, this.config),
      `Sprite name "${name}" does not match the allowed patterns (newSpriteRules.allowedNames in stitch.config.json): ${this.config.newSpriteRules?.allowedNames?.join(', ')}`,
    );
    const { width, height } = await getPngSize(fromImage);
    return await this.createAsset('sprites', name, async (tx, dir) => {
      const yy = yySpriteSchema.parse({
        name,
        parent: await tx.ensureFolder(folder),
        type: SpriteType.Default,
        origin: SpriteOrigin.MiddleCenter,
        width,
        height,
        sequence: {
          xorigin: Math.floor(width / 2),
          yorigin: Math.floor(height / 2),
        },
        frames: [{}],
      });
      await tx.copyFile(fromImage, path.join(dir, `${yy.frames[0].name}.png`));
      return yy;
    });
  }

  /**
   * Create a sound from an audio file. Defaults from the Stitch config's
   * `newSoundRules` are applied.
   * @param assetPath The asset-tree path, ending with the sound's name.
   */
  async createSound(
    assetPath: string,
    fromFile: string,
  ): Promise<Asset<'sounds'>> {
    const { name, folder } = this.parseNewAssetPath(assetPath);
    assert(
      isValidSoundName(name, this.config),
      `Sound name "${name}" does not match the allowed patterns (newSoundRules.allowedNames in stitch.config.json): ${this.config.newSoundRules?.allowedNames?.join(', ')}`,
    );
    const defaults = getDefaultsForNewSound(name, this.config);
    return await this.createAsset('sounds', name, async (tx, dir) => {
      const soundFile = `${name}${path.extname(fromFile)}`;
      await tx.copyFile(fromFile, path.join(dir, soundFile));
      return {
        name,
        parent: await tx.ensureFolder(folder),
        type: defaults?.mono ? SoundChannel.Mono : SoundChannel.Stereo,
        soundFile,
        // Sound yy files have a different format in older projects
        resourceVersion: '$GMProject' in (await tx.yyp()) ? '2.0' : '1.0',
      } as Partial<YySound>;
    });
  }

  /**
   * Create an empty room, and add it to the end of the room order.
   * @param assetPath The asset-tree path, ending with the room's name.
   */
  async createRoom(assetPath: string): Promise<Asset<'rooms'>> {
    const { name, folder } = this.parseNewAssetPath(assetPath);
    return await this.createAsset('rooms', name, async (tx) => {
      const yy = yyRoomSchema.parse({
        name,
        parent: await tx.ensureFolder(folder),
        layers: [{ resourceType: 'GMRBackgroundLayer' }],
        views: Array.from({ length: 8 }, () => ({})),
      });
      yy.views[0].visible = true;
      return yy;
    });
  }

  /**
   * Create a shader with GameMaker's default pass-through source.
   * @param assetPath The asset-tree path, ending with the shader's name.
   */
  async createShader(assetPath: string): Promise<Asset<'shaders'>> {
    const { name, folder } = this.parseNewAssetPath(assetPath);
    return await this.createAsset('shaders', name, async (tx, dir) => {
      await tx.writeFile(path.join(dir, `${name}.fsh`), fshDefault);
      await tx.writeFile(path.join(dir, `${name}.vsh`), vshDefault);
      return { name, parent: await tx.ensureFolder(folder) };
    });
  }

  /**
   * Add an asset whose files already exist in the project folder (e.g. written
   * by a sprite importer) to the yyp, and put it in a folder. Its yy file must
   * be at the standard location: `<kind>/<name>/<name>.yy`.
   * @param assetPath The asset-tree path, ending with the asset's name.
   */
  async adoptAsset<K extends AssetKind>(
    kind: K,
    assetPath: string,
  ): Promise<Asset<K>> {
    const { name, folder } = this.parseNewAssetPath(assetPath);
    await this.transaction(async (tx) => {
      const yyp = await tx.yyp();
      assert(
        !yyp.resources.some((r) => key(r.id.name) === key(name)),
        `An asset named "${name}" already exists`,
      );
      const id = assetId(kind, name);
      const yyPath = path.join(this.dir, id.path);
      assert(await exists(yyPath), `No yy file found at ${yyPath}`);
      const yy = await tx.yyAt(yyPath, kind);
      (yy as { parent?: ParentRef }).parent = await tx.ensureFolder(folder);
      await this.assignGroup(tx, kind, yy as GroupedYy);
      tx.stageYy(yyPath, kind, yy);
      yyp.resources.push({ id });
      if (kind === 'rooms') yyp.RoomOrderNodes.push({ roomId: { ...id } });
    });
    return this.requireAsset(name, kind);
  }

  /**
   * Create a copy of an asset.
   * @param newAssetPath The asset-tree path for the copy, ending with its
   * name. If there's no folder, the copy goes in the source's folder.
   */
  async duplicateAsset<K extends AssetKind>(
    source: AssetRef<K>,
    newAssetPath: string,
  ): Promise<Asset<K>> {
    const original = this.requireAsset(source);
    const parts = splitPath(newAssetPath);
    const { name } = this.parseNewAssetPath(newAssetPath);
    const folder =
      parts.length > 1 ? parts.slice(0, -1) : splitPath(original.folder);
    const newId = assetId(original.kind, name);
    return (await this.createAsset(original.kind, name, async (tx, dir) => {
      const renamer = fileRenamer(original.name, name);
      await tx.copyDir(original.dir, dir, renamer);
      const yy = structuredClone(await tx.yy(original)) as Record<string, any>;
      renameInOwnYy(yy, original.kind, original.id, newId, renamer);
      yy.parent = await tx.ensureFolder(folder);
      if (original.isKind('rooms')) {
        await this.renewRoomInstanceIds(tx, yy as YyRoom, dir);
      }
      return yy as YyData<K>;
    })) as Asset<K>;
  }

  // --- Renaming & deleting assets ---

  /**
   * Rename an asset, updating every reference to it in the project's yy
   * files (parent objects, object sprites, room instances, collision events,
   * the room order, ...).
   *
   * GML code is not updated: that's the job of a code-aware layer, which
   * can pass the edits it needs as {@link RenameAssetOptions.fileEdits} so
   * that they're made along with the rename.
   *
   * The asset is replaced by a new {@link Asset}, which is returned.
   */
  async renameAsset<K extends AssetKind>(
    from: AssetRef<K>,
    to: string,
    options: RenameAssetOptions = {},
  ): Promise<Asset<K>> {
    const asset = this.requireAsset(from);
    assertIsValidIdentifier(to);
    if (to === asset.name) return asset;
    const caseOnly = key(to) === key(asset.name);
    const oldId = { ...asset.id };
    const newId = assetId(asset.kind, to);
    await this.transaction(async (tx) => {
      // (Inside the transaction, so that pending external changes are included)
      const referrers = this.listAssets().filter(
        (a) => a !== asset && referencesPath(a.yy, oldId.path),
      );
      if (!caseOnly) await this.assertNameAvailable(tx, to, asset.kind);
      const yyp = await tx.yyp();
      assert(
        yyp.resources.some((r) => key(r.id.name) === key(asset.name)),
        `Asset "${asset.name}" is not listed in the yyp`,
      );
      // (Before the asset's files are copied, so its own files are included)
      if (options.fileEdits) await this.applyFileEdits(tx, options.fileEdits);
      const renamer = fileRenamer(asset.name, to);
      const yy = structuredClone(await tx.yy(asset)) as Record<string, any>;
      const newDir = path.join(path.dirname(asset.dir), to);

      if (caseOnly) {
        // Move in place, via a temporary name (needed on case-insensitive
        // file systems)
        const temp = path.join(
          path.dirname(asset.dir),
          `${to}.stitch-${randomBytes(4).toString('hex')}`,
        );
        await tx.rename(asset.dir, temp);
        for (const file of await listFilesRecursively(temp)) {
          const relative = toPosix(path.relative(temp, file));
          const renamed = renamer(relative);
          if (renamed !== relative) {
            await tx.rename(file, path.join(temp, renamed));
          }
        }
        await tx.rename(temp, newDir);
      } else {
        await tx.copyDir(asset.dir, newDir, renamer);
        tx.deleteOnCommit(asset.dir);
      }
      renameInOwnYy(yy, asset.kind, oldId, newId, renamer);
      tx.stageYy(path.join(newDir, `${to}.yy`), asset.kind, yy as any);

      // Update references elsewhere
      replaceRefs(yyp, oldId, newId);
      for (const other of referrers) {
        const data = await tx.yy(other);
        replaceRefs(data, oldId, newId);
        tx.stageYy(other.yyPath, other.kind, data);
        if (other.isKind('objects') && asset.isKind('objects')) {
          // Collision events are named after the other object
          const file = await findCaseInsensitive(
            other.dir,
            `Collision_${oldId.name}.gml`,
          );
          if (file) {
            await tx.rename(file, path.join(other.dir, `Collision_${to}.gml`));
          }
        }
      }
    });
    return this.requireAsset(to) as Asset<K>;
  }

  /**
   * Delete an asset and its files.
   *
   * References to it are cleaned up where that's safe: object parents and
   * sprites are unset, collision events with it are removed, its instances
   * are removed from rooms, and it is removed from the room order. Any
   * remaining references are reported.
   */
  async deleteAsset(ref: AssetRef): Promise<DeleteAssetResult> {
    return await this.deleteAssets([ref]);
  }

  /**
   * Delete assets and their files, as with {@link deleteAsset}, all at once.
   * References between the deleted assets don't matter.
   * @param options.folders Folders to also delete, along with their
   * subfolders. They must not contain any assets other than those being
   * deleted. (See `planDeletion` for listing what's in them.)
   */
  async deleteAssets(
    refs: Iterable<AssetRef>,
    options?: { folders?: string[] },
  ): Promise<DeleteAssetResult> {
    const folders = (options?.folders ?? []).map(folderPathToPosix);
    assert(folders.every(Boolean), 'Cannot delete the root folder');
    return await this.transaction(async (tx) => {
      const assets = new Set([...refs].map((ref) => this.requireAsset(ref)));
      for (const folder of folders) {
        assert(
          this.listAssetsInFolder(folder, { recursive: true }).every((a) =>
            assets.has(a),
          ),
          `Cannot delete folder "${folder}": it contains assets`,
        );
      }
      const names = new Set([...assets].map((a) => key(a.name)));
      const paths = new Set([...assets].map((a) => key(a.id.path)));
      const isDeleted = (id: { path: string } | null | undefined) =>
        paths.has(key(id?.path ?? ''));
      const referencesDeleted = (yy: unknown) =>
        [...listReferencedPaths(yy)].some((p) => paths.has(p));

      const yyp = await tx.yyp();
      yyp.resources = yyp.resources.filter((r) => !names.has(key(r.id.name)));
      yyp.RoomOrderNodes = yyp.RoomOrderNodes.filter(
        (n) => !isDeleted(n.roomId),
      );
      yyp.Folders = yyp.Folders.filter(
        (f) =>
          !folders.some((folder) => isSameOrSubfolder(f.folderPath, folder)),
      );
      const referrers = this.listAssets().filter(
        (a) => assets.size && !assets.has(a) && referencesDeleted(a.yy),
      );
      const danglingReferences: string[] = [];
      for (const other of referrers) {
        const yy = (await tx.yy(other)) as Record<string, any>;
        // Unset top-level references (parentObjectId, spriteId, parentRoom, ...)
        for (const [field, value] of Object.entries(yy)) {
          if (value && typeof value === 'object' && !Array.isArray(value)) {
            if (isDeleted(value)) yy[field] = null;
          }
        }
        if (other.isKind('objects')) {
          const object = yy as YyObject;
          const removed = object.eventList.filter((e) =>
            isDeleted(e.collisionObjectId),
          );
          object.eventList = object.eventList.filter(
            (e) => !removed.includes(e),
          );
          for (const event of removed) {
            const file = await findCaseInsensitive(
              other.dir,
              `Collision_${event.collisionObjectId!.name}.gml`,
            );
            if (file) tx.deleteOnCommit(file);
          }
        } else if (other.isKind('rooms')) {
          const room = yy as YyRoom;
          const removed = new Set<string>();
          for (const layer of instanceLayers(room)) {
            layer.instances = layer.instances.filter((i) => {
              if (!isDeleted(i.objectId)) return true;
              removed.add(i.name);
              return false;
            });
          }
          room.instanceCreationOrder = room.instanceCreationOrder.filter(
            (i) => !removed.has(i.name),
          );
          for (const name of removed) {
            await this.deleteInstanceCreationCode(tx, other, name);
          }
        }
        tx.stageYy(other.yyPath, other.kind, yy as any);
        if (referencesDeleted(yy)) danglingReferences.push(other.name);
      }
      for (const asset of assets) tx.deleteOnCommit(asset.dir);
      return { danglingReferences };
    });
  }

  // --- Objects ---

  /** Set (or unset) an object's parent */
  async setObjectParent(
    object: AssetRef<'objects'>,
    parent: AssetRef<'objects'> | undefined,
  ): Promise<void> {
    const obj = this.requireAsset(object, 'objects');
    const newParent = parent ? this.requireAsset(parent, 'objects') : undefined;
    if (newParent) {
      assert(
        newParent !== obj && !this.getAncestors(newParent).includes(obj),
        `Cannot make "${newParent.name}" the parent of "${obj.name}": that would create a cycle`,
      );
    }
    await this.updateYy(obj, (yy) => {
      yy.parentObjectId = newParent ? { ...newParent.id } : null;
    });
  }

  /** Set (or unset) an object's sprite */
  async setObjectSprite(
    object: AssetRef<'objects'>,
    sprite: AssetRef<'sprites'> | undefined,
  ): Promise<void> {
    const obj = this.requireAsset(object, 'objects');
    const newSprite = sprite ? this.requireAsset(sprite, 'sprites') : undefined;
    await this.updateYy(obj, (yy) => {
      yy.spriteId = newSprite ? { ...newSprite.id } : null;
    });
  }

  /**
   * Add an event to an object, creating its GML file if needed. Returns the
   * path to the event's GML file.
   * @param event The event, or its file name (`Step_0`) or label (`Step`).
   */
  async createObjectEvent(
    object: AssetRef<'objects'>,
    event: ObjectEvent | string,
  ): Promise<string> {
    const obj = this.requireAsset(object, 'objects');
    const info = resolveEvent(event);
    const collisionWith = info.collisionObject
      ? this.requireAsset(info.collisionObject, 'objects')
      : undefined;
    return await this.transaction(async (tx) => {
      const yy = await tx.yy(obj);
      const file =
        (await findCaseInsensitive(obj.dir, `${info.name}.gml`)) ||
        path.join(obj.dir, `${info.name}.gml`);
      if (!yy.eventList.some((e) => isSameEvent(e, info))) {
        yy.eventList.push(
          yyObjectEventSchema.parse({
            eventType: info.eventType,
            eventNum: info.eventNum,
            collisionObjectId: collisionWith ? { ...collisionWith.id } : null,
          }),
        );
        tx.stageYy(obj.yyPath, obj.kind, yy);
      }
      if (!(await exists(file))) await tx.writeFile(file, '');
      return file;
    });
  }

  /** Remove an event from an object, deleting its GML file */
  async deleteObjectEvent(
    object: AssetRef<'objects'>,
    event: ObjectEvent | string,
  ): Promise<void> {
    const obj = this.requireAsset(object, 'objects');
    const info = resolveEvent(event);
    await this.transaction(async (tx) => {
      const yy = await tx.yy(obj);
      yy.eventList = yy.eventList.filter((e) => !isSameEvent(e, info));
      tx.stageYy(obj.yyPath, obj.kind, yy);
      const file = await findCaseInsensitive(obj.dir, `${info.name}.gml`);
      if (file) tx.deleteOnCommit(file);
    });
  }

  // --- Rooms ---

  /**
   * Add an instance of an object to a room, at the end of the creation
   * order. Returns the new instance's ID.
   * @param options.layer The instance layer to add it to (default: the first one). Created, above the room's other layers, if the room doesn't have it.
   * @param options.creationCode GML for the instance's creation code (an empty string makes an empty creation code file).
   */
  async addRoomInstance(
    room: AssetRef<'rooms'>,
    object: AssetRef<'objects'>,
    options?: { x?: number; y?: number; layer?: string; creationCode?: string },
  ): Promise<string> {
    const target = this.requireAsset(room, 'rooms');
    const obj = this.requireAsset(object, 'objects');
    return await this.transaction(async (tx) => {
      const yy = await tx.yy(target);
      const layers = allRoomLayers(yy);
      let layer: YyRoomInstanceLayer | undefined;
      if (options?.layer) {
        const named = layers.find((l) => key(l.name) === key(options.layer!));
        assert(
          !named || named.resourceType === 'GMRInstanceLayer',
          `Layer "${named?.name}" in ${target.name} is not an instance layer.`,
        );
        layer = named as YyRoomInstanceLayer | undefined;
      } else {
        layer = instanceLayers(yy)[0];
      }
      if (!layer) {
        // On top of the room's other layers, as GameMaker does
        const depths = layers.map((l) => l.depth ?? 0);
        layer = yyRoomInstanceLayerSchema.parse({
          ...(options?.layer ? { name: options.layer } : {}),
          depth: depths.length ? Math.min(...depths) - 100 : 0,
        });
        yy.layers.unshift(layer);
      }
      const hasCreationCode = options?.creationCode !== undefined;
      const instance = yyRoomInstanceSchema.parse({
        objectId: { ...obj.id },
        x: options?.x ?? 0,
        y: options?.y ?? 0,
        hasCreationCode,
      });
      layer.instances.push(instance);
      yy.instanceCreationOrder.push({
        name: instance.name,
        path: target.id.path,
      });
      if (hasCreationCode) {
        await tx.writeFile(
          path.join(target.dir, `InstanceCreationCode_${instance.name}.gml`),
          options!.creationCode!,
        );
      }
      tx.stageYy(target.yyPath, target.kind, yy);
      return instance.name;
    });
  }

  /** Remove an instance from a room (and its creation code, if any) */
  async removeRoomInstance(
    room: AssetRef<'rooms'>,
    instanceId: string,
  ): Promise<void> {
    const target = this.requireAsset(room, 'rooms');
    await this.transaction(async (tx) => {
      const yy = await tx.yy(target);
      for (const layer of instanceLayers(yy)) {
        layer.instances = layer.instances.filter((i) => i.name !== instanceId);
      }
      yy.instanceCreationOrder = yy.instanceCreationOrder.filter(
        (i) => i.name !== instanceId,
      );
      tx.stageYy(target.yyPath, target.kind, yy);
      await this.deleteInstanceCreationCode(tx, target, instanceId);
    });
  }

  /** Set a room's instance creation order. Must list every instance exactly once. */
  async reorderRoomInstances(
    room: AssetRef<'rooms'>,
    instanceIds: string[],
  ): Promise<void> {
    const target = this.requireAsset(room, 'rooms');
    await this.transaction(async (tx) => {
      const yy = await tx.yy(target);
      const current = new Set(yy.instanceCreationOrder.map((i) => i.name));
      const requested = new Set(instanceIds);
      assert(
        requested.size === instanceIds.length,
        'Instance IDs must be unique',
      );
      assert(
        requested.size === current.size &&
          instanceIds.every((i) => current.has(i)),
        'The new order must list every instance in the room',
      );
      yy.instanceCreationOrder = instanceIds.map((name) => ({
        name,
        path: target.id.path,
      }));
      tx.stageYy(target.yyPath, target.kind, yy);
    });
  }

  // --- Sprites ---

  /**
   * Set a sprite's origin.
   * @param origin Either one of GameMaker's origin presets (`SpriteOrigin.BottomCenter` etc.), which puts the origin where GameMaker does (see {@link spriteOriginPresetPosition}), or a position in whole pixels from the top-left of the sprite's frames (which can be outside the frames), making it a custom origin.
   */
  async setSpriteOrigin(
    sprite: AssetRef<'sprites'>,
    origin: SpriteOriginPreset | { x: number; y: number },
  ): Promise<void> {
    const target = this.requireAsset(sprite, 'sprites');
    if (typeof origin === 'object') {
      assert(
        Number.isInteger(origin.x) && Number.isInteger(origin.y),
        `A sprite's origin must be whole pixels, not (${origin.x}, ${origin.y})`,
      );
    } else {
      // (For untyped callers)
      assert(
        (origin as SpriteOrigin) !== SpriteOrigin.Custom,
        'Give a position for a custom origin',
      );
    }
    await this.updateYy(target, (yy) => {
      if (typeof origin === 'object') {
        yy.origin = SpriteOrigin.Custom;
        yy.sequence.xorigin = origin.x;
        yy.sequence.yorigin = origin.y;
      } else {
        const position = spriteOriginPresetPosition(origin, yy);
        yy.origin = origin;
        yy.sequence.xorigin = position.x;
        yy.sequence.yorigin = position.y;
      }
    });
  }

  /**
   * For a (non-Spine) sprite, the bounds of each frame's opaque pixels, in
   * frame order. A frame's bounds are `undefined` if it has no opaque pixels.
   * @param alphaTolerance Pixels whose alpha (out of 255) is at most this are transparent.
   */
  async getSpriteFrameBounds(
    sprite: AssetRef<'sprites'>,
    alphaTolerance = 0,
  ): Promise<{ frameId: string; file: string; bounds?: PixelBox }[]> {
    const target = this.requireSpriteForFrames(sprite);
    return await Promise.all(
      target.frameIds.map(async (frameId, i) => {
        const file = target.framePaths[i];
        return {
          frameId,
          file,
          bounds: await getOpaqueBounds(file, alphaTolerance),
        };
      }),
    );
  }

  /** Add PNG images as new frames at the end of a (non-Spine) sprite */
  async addSpriteFrames(
    sprite: AssetRef<'sprites'>,
    images: string[],
  ): Promise<void> {
    const target = this.requireSpriteForFrames(sprite);
    if (!images.length) return;
    const sizes = await Promise.all(images.map((i) => getPngSize(i)));
    await this.transaction(async (tx) => {
      let yy = await tx.yy(target);
      const expected = yy.frames.length
        ? { width: yy.width, height: yy.height }
        : sizes[0];
      assert(
        sizes.every(
          (s) => s.width === expected.width && s.height === expected.height,
        ),
        `All frames must be ${expected.width}x${expected.height}`,
      );
      const start = yy.frames.length;
      yy.frames.push(...images.map(() => ({}) as YySprite['frames'][number]));
      resizeSprite(yy, expected);
      yy = yySpriteSchema.parse(yy);
      for (const [i, image] of images.entries()) {
        const frameId = yy.frames[start + i].name;
        await tx.copyFile(image, path.join(target.dir, `${frameId}.png`));
      }
      tx.stageYy(target.yyPath, target.kind, yy);
    });
  }

  /** Delete frames from a (non-Spine) sprite, along with their images */
  async deleteSpriteFrames(
    sprite: AssetRef<'sprites'>,
    frameIds: string[],
  ): Promise<void> {
    const target = this.requireSpriteForFrames(sprite);
    const remaining = target.frameIds.filter((id) => !frameIds.includes(id));
    await this.reorderSpriteFrames(target, remaining);
  }

  /**
   * Set the order of a (non-Spine) sprite's frames. Frames not listed are
   * deleted, along with their images.
   */
  async reorderSpriteFrames(
    sprite: AssetRef<'sprites'>,
    frameIds: string[],
  ): Promise<void> {
    const target = this.requireSpriteForFrames(sprite);
    await this.transaction(async (tx) => {
      const yy = await tx.yy(target);
      const byId = new Map(yy.frames.map((f) => [f.name, f]));
      assert(
        frameIds.every((id) => byId.has(id)),
        "Can't reorder frames that don't exist",
      );
      assert(
        new Set(frameIds).size === frameIds.length,
        'Frame IDs must be unique',
      );
      const removed = yy.frames.filter((f) => !frameIds.includes(f.name));
      yy.frames = frameIds.map((id) => byId.get(id)!);
      tx.stageYy(target.yyPath, target.kind, yySpriteSchema.parse(yy));
      for (const frame of removed) {
        tx.deleteOnCommit(path.join(target.dir, `${frame.name}.png`));
        tx.deleteOnCommit(path.join(target.dir, 'layers', frame.name));
      }
    });
  }

  // --- Helpers ---

  /**
   * Change an asset's yy data, in a transaction. `change` gets the data as
   * read fresh from disk, and mutates it.
   */
  async updateYy<K extends AssetKind>(
    asset: Asset<K>,
    change: (yy: YyData<K>) => void,
  ): Promise<void> {
    await this.transaction(async (tx) => {
      const yy = await tx.yy(asset);
      change(yy);
      tx.stageYy(asset.yyPath, asset.kind, yy);
    });
  }

  protected requireSpriteForFrames(sprite: AssetRef<'sprites'>) {
    const target = this.requireAsset(sprite, 'sprites');
    assert(
      !target.isSpineSprite,
      `"${target.name}" is a Spine sprite, so its frames can't be edited`,
    );
    return target;
  }

  /** Split an asset-tree path into the asset name and its folder */
  protected parseNewAssetPath(assetPath: string): {
    name: string;
    folder: string[];
  } {
    const parts = splitPath(assetPath);
    const name = parts.pop();
    assert(name, `No asset name in path "${assetPath}"`);
    assertIsValidIdentifier(name);
    assert(!this.getAsset(name), `An asset named "${name}" already exists`);
    return { name, folder: parts };
  }

  /** Throw if the name is taken (checking disk, not just memory) */
  protected async assertNameAvailable(
    tx: ProjectTransaction,
    name: string,
    kind: AssetKind,
  ): Promise<void> {
    assert(!this.getAsset(name), `An asset named "${name}" already exists`);
    const yyp = await tx.yyp();
    assert(
      !yyp.resources.some((r) => key(r.id.name) === key(name)),
      `An asset named "${name}" already exists`,
    );
    const dir = await findCaseInsensitive(path.join(this.dir, kind), name);
    assert(
      !dir || !(await listDir(dir)).length,
      `The folder for "${name}" already exists and isn't empty: ${dir}`,
    );
  }

  /**
   * Create a new asset: `build` writes any extra files and returns the yy
   * data, which is then written and added to the yyp. If the Stitch config
   * assigns a group to the new asset, it's put in that group.
   */
  protected async createAsset<K extends AssetKind>(
    kind: K,
    name: string,
    build: (tx: ProjectTransaction, dir: string) => Promise<unknown>,
  ): Promise<Asset<K>> {
    await this.transaction(async (tx) => {
      await this.assertNameAvailable(tx, name, kind);
      const id = assetId(kind, name);
      const dir = path.join(this.dir, kind, name);
      tx.onRollback(() => fs.rm(dir, { recursive: true, force: true }));
      const yy = (await build(tx, dir)) as YyData<K>;
      await this.assignGroup(tx, kind, yy as GroupedYy);
      tx.stageYy(path.join(this.dir, id.path), kind, yy);
      const yyp = await tx.yyp();
      yyp.resources.push({ id });
      if (kind === 'rooms') yyp.RoomOrderNodes.push({ roomId: { ...id } });
    });
    return this.requireAsset(name, kind);
  }

  protected async deleteInstanceCreationCode(
    tx: ProjectTransaction,
    room: Asset,
    instanceId: string,
  ) {
    const file = await findCaseInsensitive(
      room.dir,
      `InstanceCreationCode_${instanceId}.gml`,
    );
    if (file) tx.deleteOnCommit(file);
  }

  /**
   * Give a room's instances new IDs (instance IDs must be unique across the
   * project), renaming their creation-code files to match.
   */
  protected async renewRoomInstanceIds(
    tx: ProjectTransaction,
    room: YyRoom,
    dir: string,
  ) {
    const renamed = new Map<string, string>();
    for (const layer of instanceLayers(room)) {
      for (const instance of layer.instances) {
        const newId = `inst_${randomBytes(4).toString('hex').toUpperCase()}`;
        renamed.set(instance.name, newId);
        instance.name = newId;
      }
    }
    for (const entry of room.instanceCreationOrder) {
      entry.name = renamed.get(entry.name) ?? entry.name;
    }
    for (const [oldId, newId] of renamed) {
      const file = await findCaseInsensitive(
        dir,
        `InstanceCreationCode_${oldId}.gml`,
      );
      if (file) {
        await tx.rename(
          file,
          path.join(dir, `InstanceCreationCode_${newId}.gml`),
        );
      }
    }
  }
}

function assetId(kind: AssetKind, name: string): YypResourceId {
  return { name, path: `${kind}/${name}/${name}.yy` };
}

function isSameOrSubfolder(folderPathYy: string, posix: string): boolean {
  const k = key(folderPathYy);
  return (
    k === key(folderPathToYy(posix)) || k.startsWith(key(`folders/${posix}/`))
  );
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A function that renames the parts of a relative path that are named after
 * an asset (e.g. `obj_old.yy`, `snd_old.wav`, `Collision_obj_old.gml`).
 */
function fileRenamer(from: string, to: string): (relative: string) => string {
  const pattern = new RegExp(
    `(?<![a-zA-Z0-9])${escapeRegex(from)}(?![a-zA-Z0-9_])`,
    'gi',
  );
  return (relative) => relative.replace(pattern, to);
}

/** Update an asset's own yy data for a new name */
function renameInOwnYy(
  yy: Record<string, any>,
  kind: AssetKind,
  from: YypResourceId,
  to: YypResourceId,
  renamer: (relative: string) => string,
) {
  replaceRefs(yy, from, to);
  yy.name = to.name;
  if ('%Name' in yy) yy['%Name'] = to.name;
  if (kind === 'sounds' && typeof yy.soundFile === 'string') {
    yy.soundFile = renamer(yy.soundFile);
  }
  if (kind === 'sprites' && yy.sequence && typeof yy.sequence === 'object') {
    yy.sequence.name = to.name;
    if ('%Name' in yy.sequence) yy.sequence['%Name'] = to.name;
  }
}

function resolveEvent(event: ObjectEvent | string): ObjectEvent {
  if (typeof event !== 'string') return event;
  const info = getEventFromFilename(event) || getEventFromLabel(event);
  assert(info, `Unknown object event: ${event}`);
  return info;
}

function isSameEvent(
  entry: YyObject['eventList'][number],
  event: ObjectEvent,
): boolean {
  const info = getEvent(
    entry.eventType,
    entry.eventNum,
    entry.collisionObjectId?.name,
  );
  return !!info && key(info.name) === key(event.name);
}
