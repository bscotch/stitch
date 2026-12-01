import { summarizeSpine, type Asset } from '@bscotch/gamemaker-project';
import type {
  SpineMessage,
  SpriteEditMessage,
  SpriteMessage,
  WebviewReadyMessage,
} from '@local-vscode/shared';
import { spinePlayer } from '@local-vscode/shared/spinePlayer';
import fsp from 'node:fs/promises';
import path from 'node:path';
import vscode from 'vscode';
import { assertInternalClaim } from './assert.mjs';
import { stitchConfig } from './config.mjs';
import { stitchEvents } from './events.mjs';
import type { StitchWorkspace } from './extension.workspace.mjs';
import { getGameMakerIcon } from './icons.mjs';
import { logger, showErrorMessage } from './log.mjs';
import { WebviewHost } from './webviews.host.mjs';

type Sprite = Asset<'sprites'>;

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

  /** An edit that hasn't been saved yet */
  protected pending:
    | { sprite: Sprite; message: SpriteEditMessage; timeout: NodeJS.Timeout }
    | undefined;
  /** The latest edit (of the sprite being shown) to have been handled */
  protected savedEdit: number | undefined;
  /** For saving one edit at a time */
  protected saving: Promise<void> = Promise.resolve();
  /** Incremented every time we send the sprite */
  protected updates = 0;

  constructor(readonly workspace: StitchWorkspace) {}

  revealPanel(sprite: Sprite) {
    this.savePending();
    if (this.editing !== sprite) this.savedEdit = undefined;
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
      this.savePending();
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

  protected onMessage(message: WebviewReadyMessage | SpriteEditMessage) {
    if (message.kind === 'ready') {
      void this.post();
      return;
    }
    const sprite = this.editing;
    if (!sprite || message.name !== sprite.name) return;
    for (const field of ['xorigin', 'yorigin', 'zoom'] as const) {
      assertInternalClaim(
        Number.isFinite(message[field]),
        `${field} is not a number`,
      );
    }
    this.zooms.set(sprite, message.zoom);
    clearTimeout(this.pending?.timeout);
    const timeout = setTimeout(() => this.savePending(), 50);
    this.pending = { sprite, message, timeout };
  }

  /** Save the pending edit (if any) now */
  protected savePending() {
    if (!this.pending) return;
    const { sprite, message, timeout } = this.pending;
    clearTimeout(timeout);
    this.pending = undefined;
    this.saving = this.saving.then(() => this.save(sprite, message));
  }

  protected async save(sprite: Sprite, message: SpriteEditMessage) {
    const { xorigin, yorigin } = message;
    const { sequence } = sprite.yy;
    if (xorigin !== sequence.xorigin || yorigin !== sequence.yorigin) {
      try {
        const project = this.workspace.getProjectOfAsset(sprite);
        await project?.gm.updateYy(sprite, (yy) => {
          yy.sequence.xorigin = xorigin;
          yy.sequence.yorigin = yorigin;
        });
      } catch (error) {
        logger.error(error);
        void showErrorMessage(`Could not save the origin of ${sprite.name}.`);
      }
    }
    if (this.editing !== sprite) return;
    this.savedEdit = message.edit;
    await this.post();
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
    const { width, height, sequence } = sprite.yy;
    const { xorigin, yorigin } = sequence;
    const { savedEdit } = this;
    const zoom = this.zooms.get(sprite) ?? computeInitialZoom(sprite);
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
    const { name } = sprite;
    return {
      kind: 'sprite',
      sprite: { name, width, height, xorigin, yorigin, frameUrls, zoom },
      savedEdit,
    };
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
    return [];
  }
}

export function computeInitialZoom(sprite: Sprite) {
  return Math.max(
    stitchConfig.initialMinSpriteEditorWidth / sprite.yy.width,
    Math.min(512 / sprite.yy.width, 1),
  );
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
