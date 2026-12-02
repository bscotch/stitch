<script lang="ts">
	let {
		label,
		name,
		value,
		placeholder,
		disabled = false,
		onchange
	}: {
		label: string;
		name: string;
		value: string;
		placeholder?: string;
		disabled?: boolean;
		/** Called when the user is done editing (not on each keystroke) */
		onchange: (value: string) => void;
	} = $props();
</script>

<label>
	<span>{label}</span>
	<input
		type="text"
		{name}
		{value}
		{placeholder}
		{disabled}
		spellcheck="false"
		onchange={(event) => {
			const input = event.currentTarget;
			onchange(input.value);
			// The input may not have the value that was actually used
			input.value = value;
		}}
		onkeydown={(event) => {
			if (event.key === 'Escape') event.currentTarget.value = value;
		}}
	/>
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
	input {
		flex: 1;
		min-width: 0;
		height: 26px;
		padding: 2px 4px;
		border-radius: 2px;
	}
	input::placeholder {
		color: var(--vscode-input-placeholderForeground);
	}
	input:disabled {
		opacity: 0.5;
	}
</style>
