import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clampBounds, fullBounds, moveBounds, resizeBounds } from './mask.ts';

describe('sprite masks', () => {
	const size = { width: 50, height: 20 };
	const bounds = { left: 10, top: 5, right: 19, bottom: 9 };

	it('can be moved, within the frame', () => {
		const move = (x: number, y: number) => moveBounds(bounds, { x, y }, size);
		assert.deepEqual(move(2.4, -1.6), { left: 12, top: 3, right: 21, bottom: 7 });
		assert.deepEqual(move(-100, -100), { left: 0, top: 0, right: 9, bottom: 4 });
		assert.deepEqual(move(100, 100), { left: 40, top: 15, right: 49, bottom: 19 });
	});

	it('can be resized, within the frame', () => {
		const resize = (corner: Parameters<typeof resizeBounds>[1], x: number, y: number) =>
			resizeBounds(bounds, corner, { x, y }, size);
		assert.deepEqual(resize('top-left', 1.2, -2), { ...bounds, left: 11, top: 3 });
		assert.deepEqual(resize('top-right', 3, 1), { ...bounds, right: 22, top: 6 });
		assert.deepEqual(resize('bottom-left', -3, 1), { ...bounds, left: 7, bottom: 10 });
		assert.deepEqual(resize('bottom-right', 100, 100), { ...bounds, right: 49, bottom: 19 });
		assert.deepEqual(resize('top-left', -100, -100), { ...bounds, left: 0, top: 0 });
	});

	it('cannot be resized past the opposite corner', () => {
		assert.deepEqual(resizeBounds(bounds, 'top-left', { x: 100, y: 100 }, size), {
			...bounds,
			left: 19,
			top: 9
		});
		assert.deepEqual(resizeBounds(bounds, 'bottom-right', { x: -100, y: -100 }, size), {
			...bounds,
			right: 10,
			bottom: 5
		});
	});

	it('can be put within the frame', () => {
		assert.deepEqual(clampBounds(bounds, size), bounds);
		// (As created by older versions of Stitch)
		const past = { left: 0, top: 0, right: 50, bottom: 20 };
		assert.deepEqual(clampBounds(past, size), fullBounds(size));
		const outside = { left: 60, top: -5, right: 70, bottom: -2 };
		assert.deepEqual(clampBounds(outside, size), { left: 49, top: 0, right: 49, bottom: 0 });
		const inverted = { left: 9, top: 9, right: 3, bottom: 3 };
		assert.deepEqual(clampBounds(inverted, size), { left: 9, top: 9, right: 9, bottom: 9 });
	});
});
