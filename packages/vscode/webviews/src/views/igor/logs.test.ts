import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { IgorWebviewLog } from '@local-vscode/shared';
import { applyBatch, normalizeSavedLogs } from './logs.ts';

const log = (id: number, count = 1): IgorWebviewLog => ({
	id,
	kind: 'stdout',
	message: `log ${id}`,
	count
});
const styled = (log: IgorWebviewLog) => ({ ...log, asHtml: `<${log.id}>` });

describe('applyBatch', () => {
	it('adds new logs', () => {
		assert.deepEqual(
			applyBatch([styled(log(0))], [log(1), log(2)], 0, styled),
			[0, 1, 2].map((id) => styled(log(id)))
		);
		assert.deepEqual(applyBatch([], [log(5)], 5, styled), [styled(log(5))]);
	});

	it('updates the count of a repeated log, keeping the rest of it', () => {
		const existing = { ...styled(log(1)), asHtml: 'kept' };
		const logs = [styled(log(0)), existing];
		assert.deepEqual(applyBatch(logs, [log(1, 7), log(2)], 0, styled), [
			logs[0],
			{ ...existing, count: 7 },
			styled(log(2))
		]);
		// Unchanged, so that it can be compared
		assert.equal(logs[1].count, 1);
	});

	it('removes discarded logs', () => {
		const logs = [0, 1, 2].map((id) => styled(log(id)));
		assert.deepEqual(
			applyBatch(logs, [log(3)], 2, styled),
			[2, 3].map((id) => styled(log(id)))
		);
		assert.deepEqual(applyBatch(logs, [log(9)], 9, styled), [styled(log(9))]);
	});
});

describe('normalizeSavedLogs', () => {
	it('fills in missing IDs and counts', () => {
		assert.deepEqual(normalizeSavedLogs([{ kind: 'stdout', message: 'log 0' }, log(8, 3)]), [
			log(0),
			log(8, 3)
		]);
	});
});
