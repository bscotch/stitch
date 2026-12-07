import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LogBuffer } from '../../src/runnerLogs.mts';

describe('LogBuffer', () => {
  const add = (buffer: LogBuffer, ...messages: (string | number)[]) =>
    messages.forEach((message) => buffer.add('stdout', `${message}`));
  const summarize = (logs: LogBuffer['logs'] | undefined) =>
    logs?.map(({ id, message, count }) => `${id}:${message}x${count}`);

  it('counts consecutive repeats', () => {
    const buffer = new LogBuffer(100);
    add(buffer, 'a', 'a', 'b', 'a');
    buffer.add('stderr', 'a');
    assert.deepEqual(summarize(buffer.logs), [
      '0:ax2',
      '1:bx1',
      '2:ax1',
      '3:ax1',
    ]);
  });

  it('gives batches, including changed counts', () => {
    const buffer = new LogBuffer(100);
    assert.equal(buffer.takeBatch(), undefined);
    add(buffer, 'a', 'b', 'c');
    assert.deepEqual(summarize(buffer.takeBatch(2)), ['0:ax1', '1:bx1']);
    assert.deepEqual(summarize(buffer.takeBatch(2)), ['2:cx1']);
    assert.equal(buffer.takeBatch(), undefined);
    add(buffer, 'c', 'c');
    assert.deepEqual(summarize(buffer.takeBatch()), ['2:cx3']);
    assert.equal(buffer.takeBatch(), undefined);
    add(buffer, 'c', 'd');
    assert.deepEqual(summarize(buffer.takeBatch()), ['2:cx4', '3:dx1']);
    add(buffer, 'e');
    buffer.markAllSent();
    assert.equal(buffer.takeBatch(), undefined);
  });

  it('discards the oldest logs', () => {
    const buffer = new LogBuffer(100);
    add(buffer, 'first', 'first');
    for (let i = 0; i < 1000; i++) {
      add(buffer, i);
      assert.ok(buffer.logs.length <= 100);
    }
    assert.ok(buffer.logs.length >= 90);
    assert.equal(buffer.logs.at(-1)!.message, '999');
    assert.equal(buffer.discarded + buffer.logs.length, 1002);
    assert.equal(buffer.firstId, buffer.logs[0].id);
  });

  it('continues with the oldest log when unsent ones were discarded', () => {
    const buffer = new LogBuffer(100);
    add(buffer, 'a', 'b');
    buffer.takeBatch();
    for (let i = 0; i < 500; i++) add(buffer, i);
    assert.equal(buffer.takeBatch(1)![0].id, buffer.firstId);
    assert.equal(buffer.takeBatch(1)![0].id, buffer.firstId + 1);
  });
});
