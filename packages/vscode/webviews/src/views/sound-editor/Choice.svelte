<script lang="ts">
	import SelectField from '#lib/controls/SelectField.svelte';
	import { selectOptions } from './options.ts';

	let {
		label,
		name,
		value,
		options,
		inapplicable,
		onchange
	}: {
		label: string;
		name: string;
		value: number;
		options: { value: number; label: string; hint?: string }[];
		/** Why it doesn't apply to the sound (and so can't be changed), if it doesn't */
		inapplicable?: string;
		onchange: (value: number) => void;
	} = $props();

	let hint = $derived(inapplicable ?? options.find((o) => o.value === value)?.hint);
</script>

<div class="choice">
	<SelectField
		{label}
		{name}
		value={`${value}`}
		options={selectOptions(options, value)}
		disabled={!!inapplicable}
		onchange={(chosen) => onchange(Number(chosen))}
	/>
	{#if hint}<p>{hint}</p>{/if}
</div>

<style>
	.choice {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	p {
		margin: 0;
		margin-inline-start: var(--label-width, 0);
		padding-inline-start: 4px;
		font-size: 0.9em;
		color: var(--color-text-muted);
	}
</style>
