<script lang="ts">
	import type { SpriteBounds } from '@local-vscode/shared';
	import { corners, moveBounds, resizeBounds, type Corner, type MaskType } from './mask.ts';

	let {
		width,
		height,
		bounds,
		shape,
		onchange,
		onrelease
	}: {
		/** The size of the sprite */
		width: number;
		height: number;
		bounds: SpriteBounds;
		shape: NonNullable<MaskType['shape']>;
		/** Called while dragging. If there's neither this nor `onrelease`, it can't be changed */
		onchange?: (bounds: SpriteBounds) => void;
		onrelease?: () => void;
	} = $props();

	let overlay: HTMLElement;
	let drag: { corner?: Corner; x: number; y: number; bounds: SpriteBounds } | undefined;

	// (The bounds include the last pixels)
	let maskWidth = $derived(bounds.right - bounds.left + 1);
	let maskHeight = $derived(bounds.bottom - bounds.top + 1);

	function onpointerdown(event: PointerEvent & { currentTarget: Element }, corner?: Corner) {
		if (!onchange || event.button !== 0) return;
		// Keep following the pointer while it's dragged outside of the element
		event.currentTarget.setPointerCapture(event.pointerId);
		drag = { corner, x: event.clientX, y: event.clientY, bounds };
	}

	function onpointermove(event: PointerEvent) {
		if (!drag) return;
		// However large the image ends up being
		const rect = overlay.getBoundingClientRect();
		const distance = {
			x: ((event.clientX - drag.x) / rect.width) * width,
			y: ((event.clientY - drag.y) / rect.height) * height
		};
		const size = { width, height };
		onchange?.(
			drag.corner
				? resizeBounds(drag.bounds, drag.corner, distance, size)
				: moveBounds(drag.bounds, distance, size)
		);
	}

	function onlostpointercapture() {
		drag = undefined;
		onrelease?.();
	}
</script>

<!-- The bounds can also be set with the inputs, for keyboards etc. -->
<div class="overlay" aria-hidden="true" bind:this={overlay}>
	<div
		role="presentation"
		class={['mask', { editable: !!onchange }]}
		style:left="{(bounds.left / width) * 100}%"
		style:top="{(bounds.top / height) * 100}%"
		style:width="{(maskWidth / width) * 100}%"
		style:height="{(maskHeight / height) * 100}%"
		onpointerdown={(e) => onpointerdown(e)}
		{onpointermove}
		{onlostpointercapture}
	>
		<svg viewBox="0 0 100 100" preserveAspectRatio="none">
			{#if shape === 'rectangle'}
				<rect width="100" height="100" />
			{:else if shape === 'ellipse'}
				<ellipse cx="50" cy="50" rx="50" ry="50" />
			{:else}
				<polygon points="50,0 100,50 50,100 0,50" />
			{/if}
		</svg>
	</div>
	{#if onchange}
		{#each corners as corner (corner)}
			<div
				role="presentation"
				class={['handle', corner]}
				style:left="{((corner.endsWith('left') ? bounds.left : bounds.right + 1) / width) * 100}%"
				style:top="{((corner.startsWith('top') ? bounds.top : bounds.bottom + 1) / height) * 100}%"
				onpointerdown={(e) => onpointerdown(e, corner)}
				{onpointermove}
				{onlostpointercapture}
			></div>
		{/each}
	{/if}
</div>

<style>
	.overlay {
		--color-mask: var(--vscode-charts-blue, #3794ff);
		position: absolute;
		inset: 0;
		pointer-events: none;
	}
	.mask {
		position: absolute;
		touch-action: none;
	}
	.mask.editable {
		outline: 1px dashed var(--color-mask);
		cursor: move;
		pointer-events: auto;
	}
	svg {
		display: block;
		width: 100%;
		height: 100%;
		overflow: visible;
		fill: color-mix(in srgb, var(--color-mask) 35%, transparent);
		stroke: var(--color-mask);
		stroke-width: 1px;
	}
	svg > * {
		vector-effect: non-scaling-stroke;
	}
	.handle {
		position: absolute;
		z-index: 2;
		width: 9px;
		height: 9px;
		translate: -50% -50%;
		background-color: white;
		border: 1px solid black;
		touch-action: none;
		pointer-events: auto;
	}
	/* Easier to grab, without covering more of a small mask */
	.handle::after {
		content: '';
		position: absolute;
		inset: -4px;
	}
	.handle.top-left::after {
		inset: -6px 0 0 -6px;
	}
	.handle.top-right::after {
		inset: -6px -6px 0 0;
	}
	.handle.bottom-left::after {
		inset: 0 0 -6px -6px;
	}
	.handle.bottom-right::after {
		inset: 0 -6px -6px 0;
	}
	.top-left,
	.bottom-right {
		cursor: nwse-resize;
	}
	.top-right,
	.bottom-left {
		cursor: nesw-resize;
	}
</style>
