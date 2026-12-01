<script lang="ts">
	import NumberField from '#lib/controls/NumberField.svelte';
	import SelectField from '#lib/controls/SelectField.svelte';
	import type { SpriteInfo, SpriteProperties } from '@local-vscode/shared';
	import { clampOrigin, customOrigin, findOriginPreset, originPresets } from './origin.ts';

	let {
		sprite,
		properties,
		onedit
	}: {
		sprite: SpriteInfo;
		properties: SpriteProperties;
		onedit: (changes: Partial<SpriteProperties>) => void;
	} = $props();

	let { width, height } = $derived(sprite);
	let { xorigin, yorigin } = $derived(properties);
	let presets = $derived(originPresets(sprite));
	let current = $derived(findOriginPreset(properties, presets));
</script>

<div class="position">
	<NumberField
		label="X"
		name="xorigin"
		min={0}
		max={width - 1}
		value={xorigin}
		onchange={(x) => onedit({ origin: customOrigin, xorigin: clampOrigin(x, width) })}
	/>
	<NumberField
		label="Y"
		name="yorigin"
		min={0}
		max={height - 1}
		value={yorigin}
		onchange={(y) => onedit({ origin: customOrigin, yorigin: clampOrigin(y, height) })}
	/>
</div>
<SelectField
	label="Origin mode"
	hideLabel
	name="originPreset"
	value={`${current?.origin ?? customOrigin}`}
	options={[
		...presets.map(({ name, origin }) => ({ value: `${origin}`, label: name })),
		{ value: `${customOrigin}`, label: 'Custom' }
	]}
	onchange={(value) => {
		const preset = presets.find((p) => `${p.origin}` === value);
		onedit({
			origin: preset?.origin ?? customOrigin,
			xorigin: preset?.xorigin ?? xorigin,
			yorigin: preset?.yorigin ?? yorigin
		});
	}}
/>

<style>
	.position {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 16px;
	}
</style>
