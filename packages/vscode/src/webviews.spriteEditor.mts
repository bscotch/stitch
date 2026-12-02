import {
  listGroupNames,
  summarizeSpine,
  type Asset,
} from '@bscotch/gamemaker-project';
import type {
  SpineMessage,
  SpriteActionMessage,
  SpriteEditorPosts,
  SpriteMessage,
  SpriteProperties,
  SpriteZoomMessage,
} from '@local-vscode/shared';
import { spinePlayer } from '@local-vscode/shared/spinePlayer';
import fsp from 'node:fs/promises';
import path from 'node:path';
import vscode from 'vscode';
import { AssetEdits, runAssetEditorAction } from './assetEditors.mjs';
import { assertInternalClaim } from './assert.mjs';
import { stitchConfig } from './config.mjs';
import { stitchEvents } from './events.mjs';
import type { StitchProject } from './extension.project.mjs';
import type { StitchWorkspace } from './extension.workspace.mjs';
import { getGameMakerIcon } from './icons.mjs';
import { sortAlphaInsensitive } from './lib.mjs';
import { logger, showErrorMessage } from './log.mjs';
import {
  applySpriteChanges,
  findActualChanges,
  readSpriteProperties,
} from './spriteEdits.mjs';
import { WebviewHost } from './webviews.host.mjs';

type Sprite = Asset<'sprites'>;

const settingsSection = 'stitch.sprites.editor';
/** Where the zoom is kept when it's shared by all sprites */
const sharedZoomKey = 'stitch.spriteEditor.zoom';

/** Shows a sprite in a panel, with the page for the kind of sprite that it is */
export class StitchSpriteEditorProvider {
  panel: vscode.WebviewPanel | undefined;
  /** The sprite being shown */
  editing: Sprite | undefined;
  protected host:
    WebviewHost<'sprite-editor'> | WebviewHost<'spine-viewer'> | undefined;
  protected hostView: 'sprite-editor' | 'spine-viewer' | undefined;
  /** Zooms changed by the user, kept for when the sprite is shown again */
  protected zooms = new WeakMap<Sprite, number>();

  protected edits: AssetEdits<'sprites', Partial<SpriteProperties>>;
  /** The latest edit (of the sprite being shown) to have been handled */
  protected savedEdit: number | undefined;
  /** The latest zoom (of the sprite being shown) to have been handled */
  protected savedZoom: number | undefined;
  /** Incremented every time we send the sprite */
  protected updates = 0;

  constructor(readonly workspace: StitchWorkspace) {
    this.edits = new AssetEdits({
      workspace,
      findActualChanges,
      applyChanges: (yy, changes, { gm, asset }) =>
        applySpriteChanges(yy, changes, {
          textureGroups: listGroupNames(gm.yyp, 'texture'),
          isAssigned: !!gm.getGroupAssignment(asset),
        }),
      onHandled: async (sprite, edit) => {
        if (this.editing !== sprite) return;
        this.savedEdit = edit;
        await this.post();
      },
    });
  }

  revealPanel(sprite: Sprite) {
    this.edits.flush();
    if (this.editing !== sprite) {
      this.savedEdit = undefined;
      this.savedZoom = undefined;
    }
    this.editing = sprite;
    this.panel ||= this.createPanel();
    // (Tabs are identified by their title elsewhere)
    this.panel.title = sprite.name;
    this.panel.iconPath = getGameMakerIcon('sprites');
    this.showSprite();
    this.panel.reveal();
  }

  protected createPanel(): vscode.WebviewPanel {
    const panel = vscode.window.createWebviewPanel(
      'stitch-sprite-editor',
      'Stitch Sprite Editor',
      vscode.ViewColumn.Active,
    );
    panel.onDidDispose(() => {
      this.edits.flush();
      if (this.panel !== panel) return;
      this.panel = undefined;
      this.host?.dispose();
      this.host = undefined;
      this.hostView = undefined;
    });
    return panel;
  }

  /** Show the current state of the sprite */
  protected showSprite() {
    if (!this.panel || !this.editing) return;
    const view = this.editing.isSpineSprite ? 'spine-viewer' : 'sprite-editor';
    if (this.hostView === view) {
      void this.post();
      return;
    }
    // (The page will ask for the sprite once it's loaded)
    this.host?.dispose();
    this.hostView = view;
    const { webview } = this.panel;
    const { extensionUri } = this.workspace.ctx;
    if (view === 'sprite-editor') {
      this.host = new WebviewHost(webview, {
        extensionUri,
        view,
        onMessage: (message) => this.onMessage(message),
        resourceRoots: [
          ...this.workspace.projects.map((p) =>
            vscode.Uri.file(p.dir.absolute),
          ),
          ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri),
        ],
      });
    } else {
      this.host = new WebviewHost(webview, {
        extensionUri,
        view,
        onMessage: (message) => this.onMessage(message),
        remoteScripts: [spinePlayer.script.url],
        remoteStyles: [spinePlayer.style.url],
      });
    }
  }

  protected async onMessage(message: SpriteEditorPosts) {
    if (message.kind === 'ready') {
      void this.post();
      return;
    }
    const sprite = this.editing;
    if (!sprite || message.name !== sprite.name) return;
    if (message.kind === 'edit') {
      this.edits.add(sprite, message.edit, message.changes);
    } else if (message.kind === 'zoom') {
      this.onZoom(sprite, message);
    } else {
      await this.onAction(sprite, message);
    }
  }

  protected onZoom(sprite: Sprite, { zoom, edit }: SpriteZoomMessage) {
    assertInternalClaim(
      zoom === null || (Number.isFinite(zoom) && zoom > 0),
      'zoom is not a positive number',
    );
    if (stitchConfig.spriteZoomScope === 'shared') {
      const { workspaceState } = this.workspace.ctx;
      void workspaceState.update(sharedZoomKey, zoom ?? undefined);
    } else if (zoom === null) {
      this.zooms.delete(sprite);
    } else {
      this.zooms.set(sprite, zoom);
    }
    this.savedZoom = edit;
    void this.post();
  }

  protected async onAction(sprite: Sprite, { kind }: SpriteActionMessage) {
    // So that actions apply to what the view shows
    await this.edits.settle();
    if (kind === 'open-ide') {
      await this.workspace.getProjectOfAsset(sprite)?.openInIde();
      return;
    }
    const changed = await runAssetEditorAction(this.workspace, sprite, kind);
    // Even if there were no changes, since the view may be expecting some
    if (changed && this.editing === sprite) await this.post();
  }

  /** Send the view everything it shows */
  protected async post() {
    const { host, hostView, editing: sprite } = this;
    if (!host || !sprite) return;
    const update = ++this.updates;
    const isCurrent = () => this.host === host && this.updates === update;
    if (hostView === 'sprite-editor') {
      const message = await this.spriteMessage(sprite);
      if (!isCurrent()) return;
      void (host as WebviewHost<'sprite-editor'>).post(message);
    } else {
      const spineHost = host as WebviewHost<'spine-viewer'>;
      try {
        const message = await spineMessage(sprite);
        if (isCurrent()) void spineHost.post(message);
      } catch (error) {
        logger.error(error);
        if (!isCurrent()) return;
        void spineHost.post({
          kind: 'error',
          message: `Could not load ${sprite.name}: ${(error as Error).message}`,
        });
      }
    }
  }

  protected async spriteMessage(sprite: Sprite): Promise<SpriteMessage> {
    const webview = this.panel!.webview;
    // Everything that edits affect, all from before waiting for anything
    const { name, yy } = sprite;
    const { width, height } = yy;
    const properties = readSpriteProperties(yy);
    const gm = this.workspace.getProjectOfAsset(sprite)?.gm;
    const textureGroups = gm
      ? listGroupNames(gm.yyp, 'texture').sort(sortAlphaInsensitive)
      : [];
    const assignment = gm?.getGroupAssignment(sprite);
    const { savedEdit, savedZoom } = this;
    const zoom = this.getZoom(sprite);
    const initialWidths = {
      min: stitchConfig.minInitialSpriteWidth,
      max: stitchConfig.maxInitialSpriteWidth,
    };
    const frameUrls = await Promise.all(
      sprite.framePaths.map(async (file) => {
        const modified = await fsp.stat(file).then(
          (stat) => stat.mtimeMs,
          () => 0,
        );
        return webview
          .asWebviewUri(vscode.Uri.file(file))
          .with({ query: `modified=${modified}` })
          .toString();
      }),
    );
    return {
      kind: 'sprite',
      sprite: {
        name,
        width,
        height,
        frameUrls,
        properties,
        textureGroups,
        assignment: assignment && {
          folder: assignment.folder,
          group: assignment.expected,
        },
        zoom,
        initialWidths,
      },
      savedEdit,
      savedZoom,
    };
  }

  /** The zoom chosen by the user, if any */
  protected getZoom(sprite: Sprite): number | null {
    const zoom =
      stitchConfig.spriteZoomScope === 'shared'
        ? this.workspace.ctx.workspaceState.get<number>(sharedZoomKey)
        : this.zooms.get(sprite);
    return zoom ?? null;
  }

  /** Update what's shown, if it's a sprite of this project */
  protected onProjectChanged(project: StitchProject) {
    const { editing } = this;
    if (editing && this.workspace.getProjectOfAsset(editing) === project) {
      this.showSprite();
    }
  }

  static register(workspace: StitchWorkspace) {
    const spriteEditorProvider = new StitchSpriteEditorProvider(workspace);
    workspace.spriteEditor = spriteEditorProvider;
    stitchEvents.on('sprite-editor-open', (asset) => {
      spriteEditorProvider.revealPanel(asset);
    });
    stitchEvents.on('asset-changed', (asset) => {
      if (spriteEditorProvider.editing?.name === asset.name) {
        spriteEditorProvider.showSprite();
      }
    });
    for (const event of ['project-changed', 'config-changed'] as const) {
      stitchEvents.on(event, (project) =>
        spriteEditorProvider.onProjectChanged(project),
      );
    }
    return [
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(settingsSection)) {
          spriteEditorProvider.showSprite();
        }
      }),
    ];
  }
}

async function spineMessage(sprite: Sprite): Promise<SpineMessage> {
  const { atlas, json } = sprite.spinePaths!;
  const [atlasContent, jsonContent, summary] = await Promise.all([
    fsp.readFile(atlas),
    fsp.readFile(json),
    summarizeSpine(json),
  ]);
  const dataUri = (type: string, content: Buffer) =>
    `data:${type};base64,${content.toString('base64')}`;
  // All of the files, by name, so that the player doesn't have to load anything
  const dataUris: Record<string, string> = {
    [path.basename(atlas)]: dataUri('application/octet-stream', atlasContent),
    [path.basename(json)]: dataUri('application/json', jsonContent),
  };

  // Discover the PNGs
  const pngs = atlasContent
    .toString('utf8')
    .split(/[\r\n]+/)
    .filter((line) => line.match(/^.*\.png$/));
  await Promise.all(
    pngs.map(async (name) => {
      const file = path.join(path.dirname(atlas), name);
      try {
        dataUris[path.basename(file)] = dataUri(
          'image/png',
          await fsp.readFile(file),
        );
      } catch {
        logger.warn(`Atlas references non-existent file ${file}`);
      }
    }),
  );

  return {
    kind: 'spine',
    sprite: {
      name: sprite.name,
      width: sprite.yy.width,
      height: sprite.yy.height,
      xorigin: sprite.yy.sequence.xorigin,
      yorigin: sprite.yy.sequence.yorigin,
      atlas: path.basename(atlas),
      json: path.basename(json),
      dataUris,
      summary,
    },
  };
}
