import assert from 'node:assert/strict';
import vscode from 'vscode';
import type { StitchIgorView } from '../../src/webview.igor.mjs';
import { getProject, getWorkspace, waitFor } from './lib.mjs';

describe('runner view', () => {
  let view: StitchIgorView;
  /** Kinds of messages received from the view */
  const received: string[] = [];
  /** Messages posted to the view */
  const posted: any[] = [];

  before(async () => {
    view = (await getWorkspace()).igorView!;
    const spied = view as any;
    const { onMessage, post } = spied;
    spied.onMessage = (message: any) => {
      received.push(message.kind);
      return onMessage.call(view, message);
    };
    spied.post = (message: any) => {
      posted.push(message);
      return post.call(view, message);
    };
  });

  /** Switch to another view, so that the runner's gets unloaded */
  async function hide() {
    await vscode.commands.executeCommand('workbench.view.explorer');
    await waitFor(() => !(view as any).container?.visible, { label: 'hidden' });
  }

  const readyCount = () => received.filter((k) => k === 'ready').length;

  async function run(script: string) {
    // VSCode's own executable, as Node
    const command = {
      cmd: process.execPath,
      args: ['-e', script],
      cwd: process.cwd(),
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    };
    await view.run({
      command,
      runtime: { version: '1.2.3' },
      project: await getProject(),
    } as any);
  }

  it('loads, and shows a run', async () => {
    await hide();
    const before = readyCount();
    await run(`console.log('first <b>run</b>'); console.error('oops')`);
    await waitFor(() => readyCount() > before, { label: 'the view to load' });
    await waitFor(() => view.session?.exitCode === 0, { label: 'exit' });
    const { logs } = view.session!;
    // (The process can exit before all of its output has been received)
    await waitFor(() => logs.some((l) => l.message === 'first <b>run</b>'));
    await waitFor(() => logs.some((l) => l.kind === 'stderr'));
    assert.ok(posted.some((m) => m.kind === 'snapshot'));
  });

  it('gets the whole run after being hidden and shown again', async () => {
    await hide();
    posted.length = 0;
    const before = readyCount();
    await view.reveal();
    await waitFor(() => readyCount() > before, { label: 'the view to reload' });
    const snapshot = await waitFor(() =>
      posted.find((m) => m.kind === 'snapshot'),
    );
    assert.equal(snapshot.logs.length, view.session!.logs.length);
    assert.equal(snapshot.exitCode, 0);
  });

  it('ignores the rest of a replaced run', async () => {
    await run(`setInterval(() => console.log('old'), 10)`);
    await waitFor(() => view.session!.logs.length, { label: 'logs' });
    await run(`setTimeout(() => console.log('new'), 500)`);
    await waitFor(() => view.session!.exitCode === 0, { label: 'exit' });
    assert.ok(view.session!.logs.every((l) => l.message === 'new'));
  });
});
