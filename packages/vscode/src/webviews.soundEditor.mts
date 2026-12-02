import { listGroupNames, type Asset } from '@bscotch/gamemaker-project';
import type {
  SoundActionMessage,
  SoundEditorPosts,
  SoundMessage,
  SoundProperties,
} from '@local-vscode/shared';
import fsp from 'node:fs/promises';
import path from 'node:path';
import vscode from 'vscode';
import { AssetEdits, runAssetEditorAction } from './assetEditors.mjs';
import { stitchEvents } from './events.mjs';
import type { StitchProject } from './extension.project.mjs';
import type { StitchWorkspace } from './extension.workspace.mjs';
import { getGameMakerIcon } from './icons.mjs';
import { sortAlphaInsensitive } from './lib.mjs';
import {
  applySoundChanges,
  findActualSoundChanges,
  listUnsupportedSoundProperties,
  readSoundProperties,
} from './soundEdits.mjs';
import { WebviewHost } from './webviews.host.mjs';

type Sound = Asset<'sounds'>;

/** Shows a sound in a panel, where it can be played and its settings edited */
export class StitchSoundEditorProvider {
  panel: vscode.WebviewPanel | undefined;
  /** The sound being shown */
  editing: Sound | undefined;
  protected host: WebviewHost<'sound-editor'> | undefined;

  protected edits: AssetEdits<'sounds', Partial<SoundProperties>>;
  /** The latest edit (of the sound being shown) to have been handled */
  protected savedEdit: number | undefined;
  /** Incremented every time we send the sound */
  protected updates = 0;

  constructor(readonly workspace: StitchWorkspace) {
    this.edits = new AssetEdits({
      workspace,
      findActualChanges: findActualSoundChanges,
      applyChanges: (yy, changes, { gm, asset }) =>
        applySoundChanges(yy, changes, {
          audioGroups: listGroupNames(gm.yyp, 'audio'),
          isAssigned: !!gm.getGroupAssignment(asset),
        }),
      onHandled: async (sound, edit) => {
        if (this.editing !== sound) return;
        this.savedEdit = edit;
        await this.post();
      },
    });
  }

  revealPanel(sound: Sound) {
    this.edits.flush();
    if (this.editing !== sound) this.savedEdit = undefined;
    this.editing = sound;
    this.panel ||= this.createPanel();
    // (Tabs are identified by their title elsewhere)
    this.panel.title = sound.name;
    this.panel.iconPath = getGameMakerIcon('sounds');
    void this.post();
    this.panel.reveal();
  }

  protected createPanel(): vscode.WebviewPanel {
    const panel = vscode.window.createWebviewPanel(
      'stitch-sound-editor',
      'Stitch Sound Editor',
      vscode.ViewColumn.Active,
      // So that playback isn't interrupted by switching tabs
      { retainContextWhenHidden: true },
    );
    panel.onDidDispose(() => {
      this.edits.flush();
      if (this.panel !== panel) return;
      this.panel = undefined;
      this.host?.dispose();
      this.host = undefined;
    });
    // (The page will ask for the sound once it's loaded)
    this.host = new WebviewHost(panel.webview, {
      extensionUri: this.workspace.ctx.extensionUri,
      view: 'sound-editor',
      onMessage: (message) => this.onMessage(message),
      resourceRoots: [
        ...this.workspace.projects.map((p) => vscode.Uri.file(p.dir.absolute)),
        ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri),
      ],
    });
    return panel;
  }

  protected async onMessage(message: SoundEditorPosts) {
    if (message.kind === 'ready') {
      void this.post();
      return;
    }
    const sound = this.editing;
    if (!sound || message.name !== sound.name) return;
    if (message.kind === 'edit') {
      this.edits.add(sound, message.edit, message.changes);
    } else {
      await this.onAction(sound, message);
    }
  }

  protected async onAction(sound: Sound, { kind }: SoundActionMessage) {
    // So that actions apply to what the view shows
    await this.edits.settle();
    if (kind === 'reveal-file') {
      if (sound.soundFile) {
        await vscode.commands.executeCommand(
          'revealFileInOS',
          vscode.Uri.file(sound.soundFile),
        );
      }
      return;
    }
    const changed = await runAssetEditorAction(this.workspace, sound, kind);
    // Even if there were no changes, since the view may be expecting some
    if (changed && this.editing === sound) await this.post();
  }

  /** Send the view everything it shows */
  protected async post() {
    const { host, editing: sound } = this;
    if (!host || !sound) return;
    const update = ++this.updates;
    const message = await this.soundMessage(sound);
    if (this.host !== host || this.updates !== update) return;
    void host.post(message);
  }

  protected async soundMessage(sound: Sound): Promise<SoundMessage> {
    const webview = this.panel!.webview;
    // Everything that edits affect, all from before waiting for anything
    const { name, yy, soundFile } = sound;
    const properties = readSoundProperties(yy);
    const unsupported = listUnsupportedSoundProperties(yy);
    const gm = this.workspace.getProjectOfAsset(sound)?.gm;
    const audioGroups = gm
      ? listGroupNames(gm.yyp, 'audio').sort(sortAlphaInsensitive)
      : [];
    const assignment = gm?.getGroupAssignment(sound);
    const { savedEdit } = this;
    const stat = soundFile && (await fsp.stat(soundFile).catch(() => null));
    return {
      kind: 'sound',
      sound: {
        name,
        file: stat
          ? {
              name: path.basename(soundFile),
              url: webview
                .asWebviewUri(vscode.Uri.file(soundFile))
                .with({ query: `modified=${stat.mtimeMs}` })
                .toString(),
              size: stat.size,
            }
          : undefined,
        properties,
        unsupported,
        audioGroups,
        assignment: assignment && {
          folder: assignment.folder,
          group: assignment.expected,
        },
      },
      savedEdit,
    };
  }

  /** Update what's shown, if it's a sound of this project */
  protected onProjectChanged(project: StitchProject) {
    const { editing } = this;
    if (editing && this.workspace.getProjectOfAsset(editing) === project) {
      void this.post();
    }
  }

  static register(workspace: StitchWorkspace) {
    const provider = new StitchSoundEditorProvider(workspace);
    workspace.soundEditor = provider;
    stitchEvents.on('sound-editor-open', (asset) => {
      provider.revealPanel(asset);
    });
    stitchEvents.on('asset-changed', (asset) => {
      if (provider.editing?.name === asset.name) void provider.post();
    });
    for (const event of ['project-changed', 'config-changed'] as const) {
      stitchEvents.on(event, (project) => provider.onProjectChanged(project));
    }
    return [];
  }
}
