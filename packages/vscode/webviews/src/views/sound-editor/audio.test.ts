import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computePeaks, formatSize, formatTime, peaksPath } from './audio.ts';

describe('sound editor', () => {
	it('finds the peaks of each part of a sound, across channels', () => {
		const left = [0, 0.5, -0.25, 0, 1.5, 0];
		const right = [0, -0.75, 0, 0, 0, 0.1];
		assert.deepEqual(computePeaks([left, right], 3), {
			min: [-0.75, -0.25, 0],
			max: [0.5, 0, 1]
		});
		// Not more parts than samples
		assert.equal(computePeaks([left], 100).min.length, 6);
		assert.deepEqual(computePeaks([], 10), { min: [], max: [] });
		assert.deepEqual(computePeaks([left], 0), { min: [], max: [] });
		// Parts cover all of the samples, even if they don't divide evenly
		assert.deepEqual(computePeaks([[0, 0, 0, 0, 0.5]], 2).max, [0, 0.5]);
	});

	it('draws peaks, keeping silence visible', () => {
		assert.equal(peaksPath({ min: [-0.5], max: [0.25] }), 'M0 -0.25h1V0.5h-1z');
		assert.equal(peaksPath({ min: [0], max: [0] }), 'M0 -0.01h1V0.01h-1z');
		assert.equal(peaksPath({ min: [], max: [] }), '');
	});

	it('formats times and sizes', () => {
		assert.equal(formatTime(0), '0.00');
		assert.equal(formatTime(5.256), '5.25');
		assert.equal(formatTime(132.33), '2:12.33');
		assert.equal(formatTime(60), '1:00.00');
		assert.equal(formatTime(NaN), '0.00');
		assert.equal(formatSize(512), '512 B');
		assert.equal(formatSize(2048), '2.0 KB');
		assert.equal(formatSize(38.31 * 1024 ** 2), '38.31 MB');
	});
});
