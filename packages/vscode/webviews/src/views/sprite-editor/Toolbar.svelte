<script lang="ts">
	import IconButton from '#lib/controls/IconButton.svelte';
	import NumberField from '#lib/controls/NumberField.svelte';
	import SelectField from '#lib/controls/SelectField.svelte';
	import type { SpriteInfo, SpriteProperties } from '@local-vscode/shared';
	import type { Pixel } from './origin.ts';
	import { clampZoom, stepZoom } from './zoom.ts';

	let {
		sprite,
		properties,
		zoom,
		hovered,
		canResetZoom,
		onedit,
		onzoom,
		onreveal
	}: {
		sprite: SpriteInfo;
		properties: SpriteProperties;
		zoom: number;
		/** The sprite pixel that the pointer is over, if any */
		hovered?: Pixel;
		canResetZoom: boolean;
		onedit: (changes: Partial<SpriteProperties>) => void;
		/** Null to reset it */
		onzoom: (zoom: number | null) => void;
		onreveal: () => void;
	} = $props();

	/** Reserve space for the largest coordinates, so that the toolbar doesn't shift around */
	let coordinatesWidth = $derived(`${sprite.width - 1}, ${sprite.height - 1}`.length);

	const speedTypes = [
		{ value: '0', label: 'Frames per second' },
		{ value: '1', label: 'Frames per game frame' }
	];
</script>

<header>
	<div class="group">
		<h1>{sprite.name}</h1>
		<span class="muted" title="Width × height">{sprite.width} × {sprite.height}</span>
		<IconButton icon="list-tree" label="Reveal in Resource Tree" onclick={onreveal} />
		<span
			class="muted coordinates"
			title="Pixel under the pointer (x, y)"
			style:min-width="{coordinatesWidth}ch"
		>
			{#if hovered}{hovered.x}, {hovered.y}{/if}
		</span>
	</div>
	<div class="group">
		<NumberField
			label="Speed"
			name="playbackSpeed"
			min={0}
			step="any"
			value={properties.playbackSpeed}
			onchange={(speed) => onedit({ playbackSpeed: Math.max(speed, 0) })}
		/>
		<SelectField
			label="Speed type"
			hideLabel
			name="playbackSpeedType"
			value={`${properties.playbackSpeedType}`}
			options={speedTypes}
			onchange={(type) => onedit({ playbackSpeedType: Number(type) })}
		/>
	</div>
	<div class="group zoom">
		<IconButton icon="zoom-out" label="Zoom Out" onclick={() => onzoom(stepZoom(zoom, 'out'))} />
		<NumberField
			label="Zoom"
			hideLabel
			title="Zoom (Ctrl+Scroll)"
			name="zoom"
			unit="%"
			min={5}
			step="any"
			value={Math.round(zoom * 100)}
			onchange={(percent) => onzoom(clampZoom(percent / 100))}
		/>
		<IconButton icon="zoom-in" label="Zoom In" onclick={() => onzoom(stepZoom(zoom, 'in'))} />
		<button type="button" class="actual" title="Actual Size" onclick={() => onzoom(1)}>100%</button>
		<IconButton
			icon="discard"
			label="Reset Zoom"
			disabled={!canResetZoom}
			onclick={() => onzoom(null)}
		/>
	</div>
</header>

<style>
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 20px;
		padding: 5px 12px;
		border-block-end: 1px solid var(--color-editor-border);
	}
	.group {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	.zoom {
		gap: 2px;
		margin-inline-start: auto;
	}
	h1 {
		margin: 0;
		font-size: inherit;
		overflow-wrap: anywhere;
	}
	.muted {
		flex: none;
		color: var(--color-text-muted);
	}
	.coordinates {
		font-variant-numeric: tabular-nums;
	}
	.actual {
		padding: 3px 5px;
		color: inherit;
		font-size: inherit;
		background: none;
		border-color: transparent;
		border-radius: 5px;
	}
	.actual:hover {
		background-color: var(--vscode-toolbar-hoverBackground);
		border-color: var(--vscode-contrastBorder, transparent);
	}
</style>
