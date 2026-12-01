import type {
  IgorWebviewConfig,
  IgorWebviewExtensionPostRun,
  IgorWebviewExtensionPosts,
  IgorWebviewPosts,
} from '@local-vscode/shared';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import vscode from 'vscode';
import { assertLoudly } from './assert.mjs';
import { stitchConfig } from './config.mjs';
import { StitchEvents, stitchEvents } from './events.mjs';
import type { StitchWorkspace } from './extension.workspace.mjs';
import { registerCommand } from './lib.mjs';
import { LineSplitter, LogBuffer } from './runnerLogs.mjs';
import { assetMainFile } from './tree.items.mjs';
import { WebviewHost } from './webviews.host.mjs';

/** The latest run, for showing in the view whenever it (re)loads */
interface IgorSession {
  run: IgorWebviewExtensionPostRun;
  logs: LogBuffer;
  exitCode: number | null;
}

/** Minimum time (in ms) to collect new logs before sending them to the view */
const flushDelay = 50;

/** Where the line wrap preference is kept (for all workspaces) */
const lineWrapKey = 'runnerViewLineWrap';

export class StitchIgorView implements vscode.WebviewViewProvider {
  readonly viewType = 'bscotch-stitch-igor';
  session?: IgorSession;
  protected container?: vscode.WebviewView;
  protected host?: WebviewHost<'igor'>;
  protected lastRequest?: StitchEvents.RequestRunInWebview['payload'][0];
  protected runner?: ChildProcessWithoutNullStreams;
  /** Identifies each batch of logs, across all runs */
  protected lastBatch = 0;
  /** The batch that the view has yet to show */
  protected pendingBatch?: number;
  protected flushTimeout?: NodeJS.Timeout;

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
      this.postLineWrap();
      this.postSnapshot();
    } else if (message.kind === 'logs-rendered') {
      // (Could be about a batch from the prior run)
      if (message.batch !== this.pendingBatch) return;
      this.pendingBatch = undefined;
      // Catch up immediately (if there's more)
      if (!this.flushTimeout) this.flushLogs();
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

  protected get lineWrap(): boolean {
    return this.workspace.ctx.globalState.get<boolean>(lineWrapKey) ?? false;
  }

  protected postLineWrap() {
    this.post({ kind: 'line-wrap', wrap: this.lineWrap });
  }

  async toggleLineWrap() {
    await this.workspace.ctx.globalState.update(lineWrapKey, !this.lineWrap);
    this.postLineWrap();
  }

  /** Send everything to a view that just loaded, which can't have anything yet */
  protected postSnapshot() {
    this.pendingBatch = undefined;
    if (!this.session || !this.container?.visible) return;
    const { run, logs, exitCode } = this.session;
    logs.markAllSent();
    this.pendingBatch = ++this.lastBatch;
    this.post({
      kind: 'snapshot',
      batch: this.pendingBatch,
      run,
      exitCode,
      logs: [...logs.logs],
      firstId: logs.firstId,
      discarded: logs.discarded,
    });
  }

  protected scheduleFlush() {
    this.flushTimeout ??= setTimeout(() => {
      this.flushTimeout = undefined;
      this.flushLogs();
    }, flushDelay);
  }

  /**
   * Send the next batch of logs, unless the view is still busy with the prior one.
   * Messages can't be taken back, so if we sent logs faster than the view could
   * show them then it wouldn't be able to show a new run until it's done with the old one.
   */
  protected flushLogs() {
    if (!this.session || !this.container?.visible) return;
    if (this.pendingBatch !== undefined) return;
    const { logs } = this.session;
    const batch = logs.takeBatch();
    if (!batch) return;
    this.pendingBatch = ++this.lastBatch;
    this.post({
      kind: 'log',
      batch: this.pendingBatch,
      logs: batch,
      firstId: logs.firstId,
      discarded: logs.discarded,
    });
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
    const session: IgorSession = {
      run: runMessage,
      logs: new LogBuffer(stitchConfig.runnerViewMaxLogs),
      exitCode: null,
    };
    // Forget about any of the last run's logs that the view has yet to show
    this.session = session;
    this.pendingBatch = undefined;
    clearTimeout(this.flushTimeout);
    this.flushTimeout = undefined;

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
    for (const kind of ['stdout', 'stderr'] as const) {
      const splitter = new LineSplitter();
      const addLogs = (messages: string[]) => {
        if (!isCurrent() || !messages.length) return;
        for (const message of messages) session.logs.add(kind, message);
        this.scheduleFlush();
      };
      runner[kind].on('data', (data) => addLogs(splitter.push(data)));
      runner[kind].on('end', () => addLogs(splitter.end()));
    }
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
        return igorView.toggleLineWrap();
      }),
      registerCommand('stitch.runner.refresh', () => {
        void igorView.refreshConfig();
      }),
    ];
  }
}
