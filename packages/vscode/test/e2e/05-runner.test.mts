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
  /** The batches posted to the view and acknowledged by it, in order */
  const batches: { kind: 'posted' | 'rendered'; batch: number }[] = [];

  before(async () => {
    view = (await getWorkspace()).igorView!;
    const spied = view as any;
    const { onMessage, post } = spied;
    spied.onMessage = (message: any) => {
      received.push(message.kind);
      if (message.kind === 'logs-rendered') {
        batches.push({ kind: 'rendered', batch: message.batch });
      }
      return onMessage.call(view, message);
    };
    spied.post = (message: any) => {
      posted.push(message);
      if (message.batch) batches.push({ kind: 'posted', batch: message.batch });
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
    const { logs } = view.session!.logs;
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
    assert.equal(snapshot.logs.length, view.session!.logs.logs.length);
    assert.equal(snapshot.exitCode, 0);
  });

  it('remembers the line wrap preference', async () => {
    const lastWrap = () => posted.findLast((m) => m.kind === 'line-wrap')?.wrap;
    const initial = lastWrap();
    assert.equal(typeof initial, 'boolean');
    await vscode.commands.executeCommand('stitch.runner.toggleLineWrap');
    assert.equal(lastWrap(), !initial);
    await hide();
    posted.length = 0;
    await view.reveal();
    await waitFor(() => lastWrap() !== undefined, { label: 'the preference' });
    assert.equal(lastWrap(), !initial);
    // Put it back
    await vscode.commands.executeCommand('stitch.runner.toggleLineWrap');
    assert.equal(lastWrap(), initial);
  });

  it('opens whatever logs refer to', async () => {
    const names: string[] = (view as any).linkNames;
    assert.ok(names.includes('o_child2'));
    assert.ok(names.includes('GlobalConstructor'));

    const open = async (name: string, line?: number) => {
      await (view as any).onMessage({ kind: 'open', name, line });
      const { document, selection } = vscode.window.activeTextEditor!;
      const { line: at } = selection.active;
      return {
        path: document.uri.path.split('/').slice(-2).join('/'),
        line: at + 1,
        text: document.lineAt(at).text,
        lineCount: document.lineCount,
      };
    };
    assert.equal((await open('o_child2')).path, 'o_child2/Create_0.gml');

    // Constructors and functions, which can have names that scripts don't
    for (const name of ['GlobalConstructor', 'gml_Script_GlobalConstructor']) {
      const { path, text } = await open(name);
      assert.equal(path, 'Script1/Script1.gml');
      assert.match(text, /function GlobalConstructor/);
    }
    const inFunction = await open('gml_Script_GlobalConstructor', 20);
    assert.equal(inFunction.path, 'Script1/Script1.gml');
    assert.equal(inFunction.line, 20);

    const nested = await open('gml_Script_anon@9@GlobalConstructor@Script1', 5);
    assert.equal(nested.path, 'Script1/Script1.gml');
    assert.equal(nested.line, 5);

    // Objects whose names start with the names of others, and lines that don't exist
    for (const name of [
      'gml_Object_o_child1_child_Create_0',
      'gml_Script_anon@9@gml_Object_o_child1_child_Create_0',
    ]) {
      const { path, line, lineCount } = await open(name, 9999);
      assert.equal(path, 'o_child1_child/Create_0.gml');
      assert.equal(line, lineCount);
    }
    assert.equal(
      (await open('gml_Object_o_child1_Create_0', 1)).path,
      'o_child1/Create_0.gml',
    );
  });

  it('ignores the rest of a replaced run', async () => {
    await run(`setInterval(() => console.log('old'), 10)`);
    await waitFor(() => view.session!.logs.logs.length, { label: 'logs' });
    await run(`setTimeout(() => console.log('new'), 500)`);
    await waitFor(() => view.session!.exitCode === 0, { label: 'exit' });
    assert.ok(view.session!.logs.logs.every((l) => l.message === 'new'));
  });

  /** Whether the view has shown everything that was posted to it */
  const caughtUp = () => batches.at(-1)?.kind === 'rendered';

  it('counts repeated logs', async () => {
    await run(`
      for (let i = 0; i < 500; i++) console.log('again');
      setTimeout(() => {
        for (let i = 0; i < 500; i++) console.log('again');
        console.log('done');
      }, 500);
    `);
    const { logs } = view.session!;
    await waitFor(() => logs.logs.at(-1)?.message === 'done');
    assert.deepEqual(
      logs.logs.map((l) => [l.message, l.count]),
      [
        ['again', 1000],
        ['done', 1],
      ],
    );
    const isDone = (m: any) =>
      m.kind === 'log' && m.logs.at(-1).message === 'done';
    const last = await waitFor(() => posted.find(isDone));
    assert.equal(last.logs[0].count, 1000);
  });

  it('keeps up with lots of logs', async () => {
    batches.length = 0;
    posted.length = 0;
    await run(`for (let i = 0; i < 50000; i++) console.log('log ' + i)`);
    const { logs } = view.session!;
    await waitFor(() => logs.logs.at(-1)?.message === 'log 49999');
    const start = Date.now();
    await waitFor(
      () => caughtUp() && posted.at(-1)?.logs?.at(-1).message === 'log 49999',
      { label: 'the view to catch up', timeout: 30_000 },
    );
    console.log(`      (caught up in ${Date.now() - start}ms)`);
    assert.ok(logs.logs.length <= 10_000);
    assert.equal(logs.discarded + logs.logs.length, 50_000);
    assert.equal(posted.at(-1).discarded, logs.discarded);
    // Each batch had to be rendered before the next one was posted
    for (const [i, { kind, batch }] of batches.entries()) {
      assert.equal(kind, i % 2 ? 'rendered' : 'posted');
      if (i % 2) assert.equal(batch, batches[i - 1].batch);
    }
  });

  const flood = `
    let i = 0;
    setInterval(() => {
      for (let j = 0; j < 2000; j++) console.log('flood ' + i++);
    }, 5);
  `;

  it('shows a new run immediately during a flood of logs', async () => {
    posted.length = 0;
    await run(flood);
    await waitFor(() => view.session!.logs.discarded, { label: 'a backlog' });
    await run(`console.log('new'); setTimeout(() => {}, 1000);`);
    const start = Date.now();
    await waitFor(() => view.session!.logs.logs.length, { label: 'a log' });
    // Once the view has acknowledged it, it's visible
    await waitFor(
      () => posted.at(-1)?.logs?.at(-1).message === 'new' && caughtUp(),
    );
    console.log(`      (visible in ${Date.now() - start}ms)`);
    const runIndex = posted.findLastIndex((m) => m.kind === 'run');
    const after = posted.slice(runIndex).flatMap((m) => m.logs ?? []);
    assert.deepEqual(
      after.map((l) => l.message),
      ['new'],
    );
  });

  it('continues after being hidden during a flood of logs', async () => {
    await run(flood);
    await waitFor(() => view.session!.logs.discarded, { label: 'a backlog' });
    await hide();
    const before = readyCount();
    await view.reveal();
    await waitFor(() => readyCount() > before, { label: 'the view to reload' });
    posted.length = 0;
    await waitFor(() => posted.filter((m) => m.kind === 'log').length > 5);
    view.kill();
  });
});
