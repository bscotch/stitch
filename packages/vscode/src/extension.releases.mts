import type { GameMakerRelease } from '@bscotch/gamemaker-releases';
import { getReleasesFeed } from '@bscotch/stitch-launcher';
import type { ReleaseInfo, WebviewMessages } from '@local-vscode/shared';
import vscode from 'vscode';
import { stitchConfig } from './config.mjs';
import type { StitchWorkspace } from './extension.workspace.mjs';
import { registerCommand, showProgress } from './lib.mjs';
import { WebviewHost } from './webviews.host.mjs';

const channelsSetting = 'stitch.gameMaker.releases.notes.channels';

export class StitchReleasePickerProvider {
  protected panel: vscode.WebviewPanel | undefined;
  protected host: WebviewHost<'releases'> | undefined;
  /** Every release, as of when the panel was last opened */
  protected releases: GameMakerRelease[] = [];

  constructor(readonly workspace: StitchWorkspace) {}

  get projects() {
    // Sort alphabetically, but with the active project first.
    const active = this.workspace.getActiveProject();
    return [...this.workspace.projects].sort((a, b) => {
      if (a === active) return -1;
      if (b === active) return 1;
      return a.name.localeCompare(b.name);
    });
  }

  async revealPanel() {
    this.releases = await this.fetchReleases();
    if (this.panel) this.post();
    else this.createPanel();
    this.panel?.reveal();
  }

  protected createPanel() {
    const panel = vscode.window.createWebviewPanel(
      'stitch-release-picker',
      'GameMaker Version Picker',
      vscode.ViewColumn.Active,
      { enableFindWidget: true },
    );
    this.panel = panel;
    this.host = new WebviewHost(panel.webview, {
      extensionUri: this.workspace.ctx.extensionUri,
      view: 'releases',
      onMessage: (message) => this.onMessage(message),
    });
    panel.onDidDispose(() => {
      if (this.panel !== panel) return;
      this.panel = undefined;
      this.host = undefined;
    });
  }

  protected async onMessage(
    message: WebviewMessages['releases']['toExtension'],
  ) {
    if (message.kind === 'ready') {
      this.post();
    } else if (message.kind === 'open-channels-setting') {
      await vscode.commands.executeCommand(
        'workbench.action.openSettings',
        channelsSetting,
      );
    } else if (message.kind === 'set-version') {
      const project = await this.workspace.chooseProject();
      if (!project) return;
      await project.setIdeVersion(message.version);
      this.post();
    }
  }

  /** Send the view everything it shows */
  protected post() {
    const channels = stitchConfig.releaseNotesChannels;
    const projects = this.projects;
    const releases = this.releases
      .filter((release) => release.channels.some((c) => channels.includes(c)))
      .map((release): ReleaseInfo => ({
        version: release.version,
        runtimeVersion: release.runtime.version,
        publishedAt: new Date(release.publishedAt).toISOString(),
        channels: release.channels,
        usedBy: projects
          .filter((p) => p.ideVersion === release.version)
          .map((p) => p.name),
        canUse: projects.some((p) => p.ideVersion !== release.version),
      }));
    void this.host?.post({ kind: 'releases', channels, releases });
  }

  protected async fetchReleases() {
    const feed = await showProgress(
      () => getReleasesFeed(stitchConfig.launcherOptions),
      `Fetching GameMaker releases...`,
    );
    return feed.releases;
  }

  static register(workspace: StitchWorkspace) {
    const releasesProvider = new StitchReleasePickerProvider(workspace);
    workspace.releasePicker = releasesProvider;
    return [
      registerCommand('stitch.setGameMakerVersion', async () => {
        await releasesProvider.revealPanel();
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(channelsSetting)) releasesProvider.post();
      }),
    ];
  }
}
