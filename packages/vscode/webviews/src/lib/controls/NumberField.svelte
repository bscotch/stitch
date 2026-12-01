<script lang="ts">
	let {
		label,
		hideLabel = false,
		title,
		name,
		value,
		unit,
		min,
		max,
		step = 1,
		disabled = false,
		onchange
	}: {
		label: string;
		/** For when there's something else that shows what it is */
		hideLabel?: boolean;
		title?: string;
		name: string;
		value: number;
		unit?: string;
		min?: number;
		max?: number;
		step?: number | 'any';
		disabled?: boolean;
		onchange: (value: number) => void;
	} = $props();
</script>

<label {title}>
	{#if !hideLabel}<span>{label}</span>{/if}
	<input
		type="number"
		aria-label={hideLabel ? label : undefined}
		{name}
		{min}
		{max}
		{step}
		{value}
		{disabled}
		onchange={(event) => {
			const input = event.currentTarget;
			if (Number.isFinite(input.valueAsNumber)) onchange(input.valueAsNumber);
			// The input may not have the value that was actually used
			input.value = `${value}`;
		}}
	/>
	{#if unit}<span>{unit}</span>{/if}
</label>

<style>
	label {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	input {
		width: var(--field-width, 64px);
		height: 24px;
		padding: 2px 4px;
		border-radius: 2px;
	}
	input:disabled {
		opacity: 0.5;
	}
</style>
