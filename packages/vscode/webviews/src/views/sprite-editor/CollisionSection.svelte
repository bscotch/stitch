<script lang="ts">
	import Notice from '#lib/controls/Notice.svelte';
	import NumberField from '#lib/controls/NumberField.svelte';
	import SelectField from '#lib/controls/SelectField.svelte';
	import type {
		SpriteActionMessage,
		SpriteBounds,
		SpriteInfo,
		SpriteProperties
	} from '@local-vscode/shared';
	import { clampBounds, maskModes, maskTypes, sameBounds } from './mask.ts';

	let {
		sprite,
		properties,
		bounds,
		onedit,
		onaction
	}: {
		sprite: SpriteInfo;
		properties: SpriteProperties;
		/** As they're being shown */
		bounds: SpriteBounds;
		onedit: (changes: Partial<SpriteProperties>) => void;
		onaction: (kind: SpriteActionMessage['kind']) => void;
	} = $props();

	let { width, height } = $derived(sprite);
	let { bboxMode, collisionKind, bbox } = $derived(properties);
	let type = $derived(maskTypes.find((t) => t.kind === collisionKind));
	let isManual = $derived(bboxMode === maskModes.manual);
	let isPastFrame = $derived(
		bboxMode !== maskModes.automatic && !sameBounds(bbox, clampBounds(bbox, sprite))
	);

	const modes = [
		{ value: `${maskModes.automatic}`, label: 'Automatic' },
		{ value: `${maskModes.fullImage}`, label: 'Full Image' },
		{ value: `${maskModes.manual}`, label: 'Manual' }
	];
	let types = $derived(
		maskTypes
			.filter((t) => t.shape || t === type)
			.map((t) => ({ value: `${t.kind}`, label: t.label, disabled: !t.shape }))
	);
	let sides = $derived([
		{ side: 'left', label: 'Left', min: 0, max: bounds.right },
		{ side: 'right', label: 'Right', min: bounds.left, max: width - 1 },
		{ side: 'top', label: 'Top', min: 0, max: bounds.bottom },
		{ side: 'bottom', label: 'Bottom', min: bounds.top, max: height - 1 }
	] as const);
</script>

{#snippet openIde()}
	<button type="button" class="secondary" onclick={() => onaction('open-ide')}>
		Open in GameMaker
	</button>
{/snippet}

<div class="choices">
	<SelectField
		label="Mode"
		name="bboxMode"
		value={`${bboxMode}`}
		options={modes}
		onchange={(mode) => onedit({ bboxMode: Number(mode) })}
	/>
	<SelectField
		label="Type"
		name="collisionKind"
		value={`${collisionKind}`}
		options={types}
		onchange={(kind) => onedit({ collisionKind: Number(kind) })}
	/>
</div>

{#if bboxMode === maskModes.automatic}
	<Notice kind="warning" actions={openIde}>
		GameMaker computes automatic masks, so this one can only be seen in the GameMaker IDE.
	</Notice>
{:else if !type?.shape}
	<Notice kind="warning" actions={openIde}>
		Masks of this type can only be seen in the GameMaker IDE.
	</Notice>
{/if}

{#if bboxMode !== maskModes.automatic}
	<div class="sides">
		{#each sides as { side, label, min, max } (side)}
			<NumberField
				{label}
				name={`bbox_${side}`}
				{min}
				{max}
				disabled={!isManual}
				value={bounds[side]}
				onchange={(value) => {
					const clamped = Math.min(Math.max(Math.round(value), min), max);
					onedit({ bbox: { ...bounds, [side]: clamped } });
				}}
			/>
		{/each}
	</div>
	{#if isPastFrame}
		<Notice kind="warning">
			The saved mask doesn’t fit the {width} × {height} frame (left {bbox.left}, right {bbox.right},
			top {bbox.top}, bottom {bbox.bottom}). The part that does is shown.
			{#snippet actions()}
				<button type="button" onclick={() => onedit({ bbox: clampBounds(bbox, sprite) })}>
					Fit to Frame
				</button>
			{/snippet}
		</Notice>
	{/if}
{/if}

<style>
	.choices {
		--label-width: 40px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.sides {
		display: grid;
		grid-template-columns: auto auto;
		gap: 6px 12px;
		justify-items: end;
		justify-content: start;
	}
</style>
