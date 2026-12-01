<script lang="ts">
	import '@vscode/codicons/dist/codicon.css';

	let {
		label,
		title,
		checked,
		onchange
	}: {
		label: string;
		title?: string;
		checked: boolean;
		onchange: (checked: boolean) => void;
	} = $props();
</script>

<label {title}>
	<input type="checkbox" bind:checked={() => checked, onchange} />
	{label}
</label>

<style>
	label {
		display: flex;
		align-items: center;
		gap: 8px;
		cursor: pointer;
	}
	input {
		flex: none;
		display: grid;
		place-content: center;
		width: 18px;
		height: 18px;
		margin: 0;
		appearance: none;
		color: var(--vscode-settings-checkboxForeground, var(--vscode-input-foreground));
		background-color: var(--vscode-settings-checkboxBackground, var(--vscode-input-background));
		border: 1px solid var(--vscode-settings-checkboxBorder, var(--vscode-input-border, transparent));
		border-radius: 3px;
		cursor: pointer;
	}
	input:checked::before {
		/* VSCode's "check" icon */
		content: '\eab2';
		font: 16px/1 codicon;
	}
</style>
