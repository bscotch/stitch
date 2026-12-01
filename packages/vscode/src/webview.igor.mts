import type {
  IgorWebviewConfig,
  IgorWebviewExtensionPostRun,
  IgorWebviewExtensionPosts,
  IgorWebviewLog,
  IgorWebviewPosts,
} from '@local-vscode/shared';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import vscode from 'vscode';
import { assertLoudly } from './assert.mjs';
import { stitchConfig } from './config.mjs';
import { StitchEvents, stitchEvents } from './events.mjs';
import type { StitchWorkspace } from './extension.workspace.mjs';
import { registerCommand } from './lib.mjs';
import { assetMainFile } from './tree.items.mjs';
import { WebviewHost } from './webviews.host.mjs';

/** The latest run, for showing in the view whenever it (re)loads */
interface IgorSession {
  run: IgorWebviewExtensionPostRun;
  logs: IgorWebviewLog[];
  exitCode: number | null;
}

export class StitchIgorView implements vscode.WebviewViewProvider {
  readonly viewType = 'bscotch-stitch-igor';
  session?: IgorSession;
  protected container?: vscode.WebviewView;
  protected host?: WebviewHost<'igor'>;
  protected lastRequest?: StitchEvents.RequestRunInWebview['payload'][0];
  protected runner?: ChildProcessWithoutNullStreams;

  constructor(readonly workspace: StitchWorkspace) {}

  async reveal() {
    await vscode.commands.executeCommand(`${this.viewType}.focus`);
  }

  /** Called by VSCode each time it creates the view (e.g. after it was closed) */
  resolveWebviewView(view: vscode.WebviewView): void {
    this.container = view;
    this.host = new WebviewHost(view.webview, {
      extensionUri: this.workspace.ctx.extensionUri,
      view: 'igor',
      onMessage: (message) => this.onMessage(message),
    });
    view.onDidDispose(() => {
      if (this.container !== view) return;
      this.container = undefined;
      this.host = undefined;
    });
  }

  protected async onMessage(message: IgorWebviewPosts) {
    if (message.kind === 'ready') {
      if (this.session) this.post({ kind: 'snapshot', ...this.session });
    } else if (message.kind === 'open') {
      // Go to the asset in the editor
      const asset = this.workspace
        .getActiveProject()
        ?.getAssetByName(message.asset);
      assertLoudly(asset, `Asset not found: ${message.asset}`);
      const file =
        (asset.isKind('objects') && message.event
          ? asset.getEventFile(message.event)
          : undefined) ?? assetMainFile(asset);
      const editor = await vscode.window.showTextDocument(
        vscode.Uri.file(file),
      );
      // Go to the line
      if (message.line) {
        const line = message.line - 1;
        const range = editor.document.lineAt(line).range;
        editor.selection = new vscode.Selection(range.start, range.start);
        editor.revealRange(range);
      }
    }
  }

  protected post(message: IgorWebviewExtensionPosts) {
    // When hidden, the view will get everything once it's shown again
    if (this.container?.visible) void this.host?.post(message);
  }

  protected async getConfig(): Promise<IgorWebviewConfig> {
    await this.lastRequest?.project.reloadConfig();
    return {
      fontFamily: stitchConfig.runnerViewFontFamily,
      fontSize: stitchConfig.runnerViewFontSize,
      ...this.lastRequest?.project.config.gameConsoleStyle,
    };
  }

  async refreshConfig() {
    const config = await this.getConfig();
    if (this.session) this.session.run.config = config;
    this.post({ kind: 'config', config });
  }

  kill() {
    const pid = this.runner?.pid;
    if (typeof pid !== 'number') return;
    if (this.runner?.exitCode !== null) {
      // Then it's already dead
      return;
    }
    // Doesn't terminate on Windows...
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', `${pid}`, '/f', '/t']);
    } else {
      this.runner.kill();
    }
  }

  async run(event: StitchEvents.RequestRunInWebview['payload'][0]) {
    // The view might still be loading after this, in which
    // case it'll get the whole session once it's ready
    await this.reveal();
    this.kill();
    // Make sure our config is up to date for styling
    this.lastRequest = event;
    const runMessage: IgorWebviewExtensionPostRun = {
      kind: 'run',
      runtimeVersion: event.runtime.version,
      cmd: event.command.cmd,
      args: event.command.args,
      projectName: event.project.name,
      projectDir: event.project.dir.absolute,
      config: await this.getConfig(),
    };
    const session: IgorSession = { run: runMessage, logs: [], exitCode: null };
    this.session = session;

    // Tell the view we're about to run!
    this.post(runMessage);

    // No shell: the arguments are passed through exactly as built
    const runner = spawn(event.command.cmd, event.command.args, {
      cwd: event.command.cwd,
      env: {
        ...event.command.env,
        STITCH_VSCODE_RUNNER: 'custom',
      },
    });
    this.runner = runner;

    // A killed runner can still have output after the next one has started
    const isCurrent = () => this.session === session;
    const addLogs = (data: Buffer, stream: 'stdout' | 'stderr') => {
      if (!isCurrent()) return;
      const logs = logsFromStdio(data, stream);
      session.logs.push(...logs);
      this.post({ kind: 'log', logs });
    };
    runner.stdout.on('data', (data) => addLogs(data, 'stdout'));
    runner.stderr.on('data', (data) => addLogs(data, 'stderr'));
    runner.on('exit', (code) => {
      if (this.runner === runner) this.runner = undefined;
      if (!isCurrent()) return;
      session.exitCode = code;
      this.post({ kind: 'exited', code });
    });
  }

  static register(workspace: StitchWorkspace) {
    const igorView = new StitchIgorView(workspace);
    workspace.igorView = igorView;
    stitchEvents.on('request-run-project-in-webview', (payload) => {
      void igorView.run(payload);
    });
    stitchEvents.on('request-kill-project-in-webview', () => {
      console.log('Killing runner', !!igorView.runner);
      igorView.kill();
    });
    return [
      vscode.window.registerWebviewViewProvider(igorView.viewType, igorView),
      registerCommand('stitch.runner.toggleSearchWidget', () => {
        igorView.post({ kind: 'toggle-search' });
      }),
      registerCommand('stitch.runner.toggleLineWrap', () => {
        igorView.post({ kind: 'toggle-line-wrap' });
      }),
      registerCommand('stitch.runner.refresh', () => {
        void igorView.refreshConfig();
      }),
    ];
  }
}

function logsFromStdio(
  data: Buffer,
  kind: IgorWebviewLog['kind'],
): IgorWebviewLog[] {
  return data
    .toString()
    .split(/\r?\n/)
    .filter((message) => !!message)
    .map((message) => ({ kind, message }));
}
