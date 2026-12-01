import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { effectiveZoom, stepZoom, wheelZoom } from './zoom.ts';

describe('sprite zooms', () => {
	const zoomFor = (
		spriteWidth: number,
		options: Partial<Parameters<typeof effectiveZoom>[0]> & { min?: number; max?: number } = {}
	) =>
		effectiveZoom({
			zoom: null,
			spriteWidth,
			initialWidths: { min: options.min ?? 128, max: options.max ?? 512 },
			availableWidth: 2000,
			pixelRatio: 1,
			...options
		});

	it('default to being within the initial widths', () => {
		assert.equal(zoomFor(64), 2);
		assert.equal(zoomFor(256), 1);
		assert.equal(zoomFor(1024), 0.5);
		// The minimum wins
		assert.equal(zoomFor(100, { min: 200, max: 50 }), 2);
	});

	it('default to the actual size without limits', () => {
		for (const pixelRatio of [1, 1.5]) {
			for (const width of [8, 64, 1024]) {
				assert.equal(zoomFor(width, { min: 0, max: 0, pixelRatio }), 1);
			}
		}
	});

	it('default to what fits', () => {
		assert.equal(zoomFor(100, { min: 200, availableWidth: 50 }), 0.5);
		assert.equal(zoomFor(100, { min: 200, availableWidth: 0 }), 2);
		assert.equal(zoomFor(100, { min: 200, availableWidth: 50, pixelRatio: 2 }), 1);
	});

	it('default to the same displayed widths at any pixel ratio', () => {
		for (const pixelRatio of [1, 1.5, 2]) {
			const displayed = (width: number) => (width * zoomFor(width, { pixelRatio })) / pixelRatio;
			assert.equal(displayed(64), 128);
			assert.equal(displayed(2048), 512);
		}
	});

	it('are exact when set by the user', () => {
		assert.equal(zoomFor(100, { zoom: 7, availableWidth: 50, pixelRatio: 2 }), 7);
	});

	it('can be stepped through', () => {
		assert.equal(stepZoom(1, 'in'), 1.5);
		assert.equal(stepZoom(1, 'out'), 0.75);
		assert.equal(stepZoom(1.3, 'in'), 1.5);
		assert.equal(stepZoom(1.3, 'out'), 1);
		assert.equal(stepZoom(64, 'in'), 64);
		assert.equal(stepZoom(0.05, 'out'), 0.05);
	});

	it('can be changed with the mouse wheel', () => {
		assert.ok(wheelZoom(1, -100) > 1);
		assert.ok(wheelZoom(1, 100) < 1);
		assert.equal(wheelZoom(1, -1e6), 64);
		assert.equal(wheelZoom(1, 1e6), 0.05);
	});
});
