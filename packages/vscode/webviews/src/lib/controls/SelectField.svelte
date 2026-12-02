<script lang="ts">
	let {
		label,
		hideLabel = false,
		name,
		value,
		options,
		disabled = false,
		onchange
	}: {
		label: string;
		/** For when there's something else that shows what it is */
		hideLabel?: boolean;
		name: string;
		value: string;
		options: { value: string; label: string; disabled?: boolean }[];
		disabled?: boolean;
		/** It keeps showing the current value until that's changed */
		onchange: (value: string) => void;
	} = $props();
</script>

<label>
	{#if !hideLabel}<span>{label}</span>{/if}
	<select
		aria-label={hideLabel ? label : undefined}
		{name}
		{value}
		{disabled}
		onchange={(event) => {
			const select = event.currentTarget;
			const chosen = select.value;
			onchange(chosen);
			select.value = value;
		}}
	>
		{#each options as option (option.value)}
			<option value={option.value} disabled={option.disabled}>{option.label}</option>
		{/each}
	</select>
</label>

<style>
	label {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	span {
		flex: none;
		width: var(--label-width, auto);
	}
	select {
		flex: 1;
		min-width: 0;
		height: 26px;
		padding: 2px 4px;
		border-radius: 2px;
	}
	select:disabled {
		opacity: 0.5;
	}
</style>
