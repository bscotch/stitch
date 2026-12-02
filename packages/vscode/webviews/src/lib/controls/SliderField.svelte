<script lang="ts">
	let {
		label,
		name,
		value,
		min,
		max,
		step,
		oninput,
		onchange
	}: {
		label: string;
		name: string;
		value: number;
		min: number;
		max: number;
		step: number;
		/** While it's being dragged */
		oninput?: (value: number) => void;
		/** Once it's been changed (by the slider or by typing a number) */
		onchange: (value: number) => void;
	} = $props();

	const clamp = (n: number) => Math.min(Math.max(n, min), max);
</script>

<div class="field">
	<label for={`${name}-slider`}>{label}</label>
	<div class="inputs">
		<input
			id={`${name}-slider`}
			type="range"
			{name}
			{min}
			{max}
			{step}
			{value}
			oninput={(event) => oninput?.(event.currentTarget.valueAsNumber)}
			onchange={(event) => onchange(event.currentTarget.valueAsNumber)}
		/>
		<input
			type="number"
			aria-label={label}
			{min}
			{max}
			{step}
			{value}
			onchange={(event) => {
				const input = event.currentTarget;
				if (Number.isFinite(input.valueAsNumber)) onchange(clamp(input.valueAsNumber));
				// The input may not have the value that was actually used
				input.value = `${value}`;
			}}
		/>
	</div>
</div>

<style>
	.field {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	label {
		flex: none;
		width: var(--label-width, auto);
	}
	.inputs {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	input[type='range'] {
		flex: 1;
		min-width: 0;
		margin: 0;
		padding: 0;
		accent-color: var(--vscode-button-background);
		background: none;
		border: none;
	}
	input[type='number'] {
		flex: none;
		width: 56px;
		height: 24px;
		padding: 2px 4px;
		border-radius: 2px;
	}
</style>
