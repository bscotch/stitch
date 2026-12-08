<script lang="ts">
	import type { SpriteBounds, SpriteInfo, SpriteProperties } from '@local-vscode/shared';
	import MaskOverlay from './MaskOverlay.svelte';
	import type { MaskType } from './mask.ts';
	import {
		clampOrigin,
		originFromPoint,
		pixelFromPoint,
		type Origin,
		type Pixel
	} from './origin.ts';

	let {
		sprite,
		properties,
		scale,
		mask,
		moveOrigin,
		onorigin,
		onmask,
		onmaskrelease,
		onhover
	}: {
		sprite: SpriteInfo;
		properties: SpriteProperties;
		/** The displayed size (in CSS pixels) of one sprite pixel */
		scale: number;
		/** The collision mask to show, if any */
		mask?: {
			bounds: SpriteBounds;
			shape: NonNullable<MaskType['shape']>;
			isEditable: boolean;
		};
		/** Whether the origin can be moved by clicking anywhere on frames, or only by dragging it */
		moveOrigin?: 'anywhere' | 'drag';
		onorigin: (origin: Origin) => void;
		onmask: (bounds: SpriteBounds) => void;
		onmaskrelease: () => void;
		/** The sprite pixel that the pointer is over, or undefined once it leaves the frames */
		onhover?: (pixel: Pixel | undefined) => void;
	} = $props();

	let { width, height } = $derived(sprite);
	let { xorigin, yorigin } = $derived(properties);

	function setOrigin(event: PointerEvent & { currentTarget: HTMLElement }) {
		if (moveOrigin !== 'anywhere' || !(event.buttons & 1)) return;
		// Keep following the pointer while it's dragged outside of the image
		event.currentTarget.setPointerCapture(event.pointerId);
		const origin = originFromPoint(
			{ x: event.clientX, y: event.clientY },
			event.currentTarget.getBoundingClientRect(),
			sprite
		);
		if (origin.xorigin !== xorigin || origin.yorigin !== yorigin) onorigin(origin);
	}

	let hovered: Pixel | undefined;

	function hover(event: PointerEvent & { currentTarget: HTMLElement }) {
		// (While the pointer is captured, e.g. while dragging, this is the nearest pixel)
		const pixel = pixelFromPoint(
			{ x: event.clientX, y: event.clientY },
			event.currentTarget.getBoundingClientRect(),
			sprite
		);
		if (pixel.x === hovered?.x && pixel.y === hovered?.y) return;
		hovered = pixel;
		onhover?.(pixel);
	}

	function unhover() {
		if (!hovered) return;
		hovered = undefined;
		onhover?.(undefined);
	}

	let drag: { x: number; y: number; origin: Origin } | undefined;

	function startDrag(event: PointerEvent & { currentTarget: HTMLElement }) {
		if (moveOrigin !== 'drag' || event.button !== 0) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		drag = { x: event.clientX, y: event.clientY, origin: { xorigin, yorigin } };
	}

	function dragOrigin(event: PointerEvent & { currentTarget: HTMLElement }) {
		if (!drag) return;
		const distance = (pixels: number) => Math.round(pixels / scale);
		const x = distance(event.clientX - drag.x);
		const y = distance(event.clientY - drag.y);
		// (Origins that are outside of the frame shouldn't change unless they're moved)
		const origin = {
			xorigin: x ? clampOrigin(drag.origin.xorigin + x, width) : drag.origin.xorigin,
			yorigin: y ? clampOrigin(drag.origin.yorigin + y, height) : drag.origin.yorigin
		};
		if (origin.xorigin !== xorigin || origin.yorigin !== yorigin) onorigin(origin);
	}
</script>

<ol class="reset" style:--sprite-width={width} style:--scale={scale}>
	{#each sprite.frameUrls as url (url)}
		<!-- The origin can also be set with the inputs, for keyboards etc. -->
		<li
			class={{ 'sets-origin': moveOrigin === 'anywhere' }}
			onpointerdown={setOrigin}
			onpointermove={(event) => {
				hover(event);
				setOrigin(event);
			}}
			onpointerleave={unhover}
		>
			<img src={url} alt="" draggable="false" style:aspect-ratio="{width} / {height}" />
			{#if mask}
				<MaskOverlay
					{width}
					{height}
					bounds={mask.bounds}
					shape={mask.shape}
					onchange={mask.isEditable ? onmask : undefined}
					onrelease={mask.isEditable ? onmaskrelease : undefined}
				/>
			{/if}
			<!-- As percentages, so that this is right however large the image ends up being -->
			<div
				role="presentation"
				class={['crosshair', { draggable: moveOrigin === 'drag' }]}
				style:left="{(xorigin / width) * 100}%"
				style:top="{(yorigin / height) * 100}%"
				onpointerdown={startDrag}
				onpointermove={dragOrigin}
				onlostpointercapture={() => (drag = undefined)}
			></div>
		</li>
	{/each}
</ol>

<style>
	ol {
		display: flex;
		flex-wrap: wrap;
		gap: 16px;
	}
	ol > li {
		--checker: color-mix(in srgb, var(--color-text) 12%, transparent);
		position: relative;
		flex: none;
		/* So that the crosshair can be sized based on the displayed size of the image */
		container-type: inline-size;
		width: calc(1px * var(--sprite-width) * var(--scale));
		user-select: none;
		/* Not a border, since that would offset the image from its box */
		outline: 1px solid var(--color-text-muted);
		background: repeating-conic-gradient(var(--checker) 0 25%, transparent 0 50%) 0 0 / 16px 16px;
	}
	.sets-origin {
		cursor: crosshair;
		touch-action: none;
	}
	img {
		display: block;
		width: 100%;
	}
	.crosshair {
		/* The displayed size of one sprite pixel */
		--pixel: calc(100cqw / var(--sprite-width));
		/* Keep the crosshair visible when zoomed out */
		--stroke: max(1px, var(--pixel));
		--size: calc(3 * var(--stroke));
		--offset: calc((var(--pixel) - var(--size)) / 2);
		position: absolute;
		width: var(--size);
		height: var(--size);
		transform: translate(var(--offset), var(--offset));
		border: var(--stroke) solid red;
		pointer-events: none;
	}
	.crosshair.draggable {
		/* Above the mask, but below its handles (which may be at the same position) */
		z-index: 1;
		cursor: move;
		touch-action: none;
		pointer-events: auto;
	}
	/* Easier to grab, however small it is */
	.crosshair.draggable::after {
		content: '';
		position: absolute;
		inset: calc(-1 * var(--stroke) - 3px);
	}
</style>
