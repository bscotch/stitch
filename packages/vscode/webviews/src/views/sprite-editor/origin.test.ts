import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	customOrigin,
	findOriginPreset,
	originFromPoint,
	originPresets,
	pixelFromPoint
} from './origin.ts';

describe('sprite origins', () => {
	const sprite = { width: 50, height: 20 };

	it('come from positions on the image, however large it is', () => {
		for (const scale of [0.5, 1, 3.7]) {
			const image = { left: 100, top: 10, width: 50 * scale, height: 20 * scale };
			const at = (x: number, y: number) =>
				originFromPoint({ x: 100 + x * scale, y: 10 + y * scale }, image, sprite);
			assert.deepEqual(at(0.5, 0.5), { xorigin: 0, yorigin: 0 });
			assert.deepEqual(at(25.5, 7.5), { xorigin: 25, yorigin: 7 });
			assert.deepEqual(at(49.5, 19.5), { xorigin: 49, yorigin: 19 });
			// Outside of the image
			assert.deepEqual(at(-5, 100), { xorigin: 0, yorigin: 19 });
		}
	});

	it('use the same pixels as hovering', () => {
		const image = { left: 100, top: 10, width: 50 * 3.7, height: 20 * 3.7 };
		for (const point of [
			{ x: 101, y: 11 },
			{ x: 190.3, y: 50.9 },
			{ x: 90, y: 500 }
		]) {
			const { x, y } = pixelFromPoint(point, image, sprite);
			assert.deepEqual(originFromPoint(point, image, sprite), { xorigin: x, yorigin: y });
		}
	});

	it('have presets', () => {
		const presets = originPresets(sprite);
		assert.equal(presets.length, 9);
		assert.deepEqual(presets[0], { name: 'Top Left', origin: 0, xorigin: 0, yorigin: 0 });
		assert.deepEqual(presets[4], { name: 'Middle Center', origin: 4, xorigin: 25, yorigin: 10 });
		assert.deepEqual(presets[8], { name: 'Bottom Right', origin: 8, xorigin: 50, yorigin: 20 });

		const center = { origin: 4, xorigin: 25, yorigin: 10 };
		assert.equal(findOriginPreset(center, presets)?.name, 'Middle Center');
		assert.equal(findOriginPreset({ ...center, origin: customOrigin }, presets), undefined);
		assert.equal(findOriginPreset({ ...center, xorigin: 24 }, presets), undefined);
	});
});
