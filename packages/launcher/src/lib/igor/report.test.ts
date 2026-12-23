import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { IgorOutputSummary } from './logs.ts';
import { formatIgorRunReport, summarizeIgorRun } from './report.ts';
import type { IgorResult } from './run.ts';

function result(
  output: Partial<IgorOutputSummary> = {},
  changes: Partial<IgorResult> = {},
  command = 'Run',
): IgorResult {
  return {
    exitCode: 0,
    signal: null,
    success: true,
    stdout: '',
    stderr: '',
    logFile: '/tmp/igor.log',
    timedOut: false,
    aborted: false,
    ...changes,
    command: {
      command,
      target: 'linux',
      compiler: 'vm',
      runtime: { version: '2026.100.0.1' },
    } as IgorResult['command'],
    output: {
      hookErrors: [],
      compileErrors: [],
      igorErrors: [],
      runtimeErrors: [],
      gameStarted: true,
      ...output,
    },
  };
}

const linux = { os: 'linux' } as const;

describe('Summarizing Igor runs', () => {
  it('succeeds when the game started and exited cleanly', async () => {
    const report = await summarizeIgorRun(result(), linux);
    assert.equal(report.success, true);
    assert.equal(report.gameStarted, true);
    assert.equal(report.runtime, '2026.100.0.1');
    assert.match(formatIgorRunReport(report), /^Succeeded\. Igor's log/);
  });

  it("fails when the game didn't start or exited with an error", async () => {
    const notStarted = await summarizeIgorRun(
      result({ gameStarted: false }),
      linux,
    );
    assert.equal(notStarted.success, false);
    assert.match(formatIgorRunReport(notStarted), /The game didn't start\./);
    const exited = await summarizeIgorRun(result({ gameExitCode: 3 }), linux);
    assert.equal(exited.success, false);
    assert.match(formatIgorRunReport(exited), /exited with code 3/);
  });

  it("doesn't track the game on macOS", async () => {
    const report = await summarizeIgorRun(result({ gameStarted: false }), {
      os: 'mac',
    });
    assert.equal(report.success, true);
    assert.equal(report.gameStarted, undefined);
  });

  it("doesn't need a game for other commands", async () => {
    const report = await summarizeIgorRun(
      result({ gameStarted: false }, {}, 'Compile'),
      linux,
    );
    assert.equal(report.success, true);
    assert.equal(report.gameStarted, undefined);
  });

  it('succeeds when stopped, despite the exit code', async () => {
    const stopped = {
      exitCode: null,
      success: false,
      signal: 'SIGTERM' as const,
    };
    const timedOut = await summarizeIgorRun(
      result({}, { ...stopped, timedOut: true }),
      linux,
    );
    assert.equal(timedOut.success, true);
    assert.match(
      formatIgorRunReport(timedOut, { gameTimeoutMs: 5000 }),
      /Stopped the game after 5s\./,
    );
    const aborted = await summarizeIgorRun(
      result({ gameStarted: false }, { ...stopped, aborted: true }),
      linux,
    );
    assert.equal(aborted.success, true);
    assert.equal(aborted.stopped, true);
  });

  it('fails on hook errors, showing their output', async () => {
    const report = await summarizeIgorRun(
      result(
        {
          gameStarted: false,
          hookErrors: [
            {
              hook: 'pre_project_step',
              script: '/game/pre_project_step.sh',
              exitCode: 3,
              output: ['bad data'],
            },
          ],
        },
        { exitCode: 1, success: false },
      ),
      linux,
    );
    assert.equal(report.success, false);
    assert.equal(
      formatIgorRunReport(report),
      [
        'The pre_project_step hook failed (exit code 3):',
        '  /game/pre_project_step.sh',
        '    bad data',
        "Failed. Igor's log: /tmp/igor.log",
      ].join('\n'),
    );
  });

  it('fails on compile and runtime errors', async () => {
    const report = await summarizeIgorRun(
      result({
        compileErrors: [
          {
            message: 'unexpected symbol',
            frame: 'gml_Object_o_a_Step_0',
            line: 3,
          },
        ],
        runtimeErrors: [
          {
            message: 'Oops',
            event: 'Create Event',
            object: 'o_a',
            stack: [{ frame: 'gml_Object_o_a_Create_0', line: 2 }],
          },
        ],
      }),
      linux,
    );
    assert.equal(report.success, false);
    const text = formatIgorRunReport(report);
    assert.match(
      text,
      /1 compile error:\n {2}gml_Object_o_a_Step_0 \(line 3\): unexpected symbol/,
    );
    assert.match(
      text,
      /Runtime error in Create Event of o_a:\n {2}Oops\n {4}at gml_Object_o_a_Create_0 \(line 2\)/,
    );
  });
});
