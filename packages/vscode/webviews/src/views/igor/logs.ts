import type { IgorWebviewLog } from '@local-vscode/shared';

/**
 * Get the logs updated with a new batch, whose first log can be an updated
 * version of the last one we already have. Logs older than `firstId` are removed.
 */
export function applyBatch<Log extends IgorWebviewLog>(
	logs: Log[],
	batch: IgorWebviewLog[],
	firstId: number,
	toLog: (log: IgorWebviewLog) => Log
): Log[] {
	// Both are in order, so anything to remove is at the start
	const start = logs.findIndex((log) => log.id >= firstId);
	const updated = start === -1 ? [] : logs.slice(start);
	const last = updated.at(-1);
	if (last && last.id === batch[0]?.id) {
		updated[updated.length - 1] = { ...last, count: batch[0].count };
		batch = batch.slice(1);
	}
	for (const log of batch) {
		updated.push(toLog(log));
	}
	return updated;
}

/** Fill in what's missing from logs that were saved by older versions */
export function normalizeSavedLogs(
	logs: (Pick<IgorWebviewLog, 'kind' | 'message'> & Partial<IgorWebviewLog>)[]
): IgorWebviewLog[] {
	return logs.map(({ id, kind, message, count }, i) => ({
		id: id ?? i,
		kind,
		message,
		count: count ?? 1
	}));
}
