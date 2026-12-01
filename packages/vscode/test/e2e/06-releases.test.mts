import assert from 'node:assert/strict';
import vscode from 'vscode';
import type { ReleasesMessage } from '../../shared/index.js';
import { getProject, getWorkspace, waitFor } from './lib.mjs';

describe('GameMaker version picker', () => {
  const settings = () =>
    vscode.workspace.getConfiguration('stitch.gameMaker.releases.notes');
  let picker: any;
  let messages: ReleasesMessage[];

  before(async () => {
    picker = (await getWorkspace()).releasePicker;
    const release = (version: string, channel: string) => ({
      version,
      runtime: { version: `${version}1` },
      publishedAt: '2026-01-01T00:00:00Z',
      channels: [channel],
    });
    const releases = [
      release('2026.1.0.1', 'monthly'),
      release('2026.2.0.2', 'beta'),
    ];
    picker.fetchReleases = () => Promise.resolve(releases);
    // Keep track of everything sent to the view
    const { createPanel } = picker;
    picker.createPanel = () => {
      createPanel.call(picker);
      messages = [];
      const { host } = picker;
      const { post } = host;
      host.post = (message: ReleasesMessage) => {
        messages.push(message);
        return post.call(host, message);
      };
    };
    await settings().update('channels', ['monthly', 'beta']);
  });

  after(async () => {
    picker.panel?.dispose();
    await settings().update('channels', undefined);
  });

  it('lists releases once the view loads', async () => {
    await vscode.commands.executeCommand('stitch.setGameMakerVersion');
    const message = await waitFor(() => messages[0], { label: 'ready' });
    assert.deepEqual(
      message.releases.map((r) => [r.version, r.runtimeVersion, r.canUse]),
      [
        ['2026.1.0.1', '2026.1.0.11', true],
        ['2026.2.0.2', '2026.2.0.21', true],
      ],
    );
  });

  it('updates when the version is set', async () => {
    const project = await getProject();
    const original = project.ideVersion;
    try {
      await picker.onMessage({ kind: 'set-version', version: '2026.1.0.1' });
      assert.equal(project.ideVersion, '2026.1.0.1');
      const [used] = messages.at(-1)!.releases;
      assert.deepEqual(used.usedBy, [project.name]);
      assert.equal(used.canUse, false);
    } finally {
      await project.setIdeVersion(original);
    }
  });

  it('updates when the channels setting changes', async () => {
    await settings().update('channels', ['beta']);
    const message = await waitFor(() =>
      messages.find((m) => m.channels.length === 1),
    );
    assert.deepEqual(
      message.releases.map((r) => r.version),
      ['2026.2.0.2'],
    );
  });

  it('can be closed and opened again', async () => {
    picker.panel.dispose();
    await waitFor(() => !picker.panel);
    await vscode.commands.executeCommand('stitch.setGameMakerVersion');
    await waitFor(() => messages[0], { label: 'ready' });
  });
});
