<script lang="ts">
	import Icon, { type IconName } from '#lib/Icon.svelte';

	let {
		icon,
		label,
		disabled = false,
		onclick
	}: {
		icon: IconName;
		/** Also the tooltip */
		label: string;
		disabled?: boolean;
		onclick: () => void;
	} = $props();
</script>

<button type="button" title={label} aria-label={label} {disabled} {onclick}>
	<Icon name={icon} />
</button>

<style>
	button {
		display: inline-flex;
		padding: 2px;
		color: var(--vscode-icon-foreground, var(--color-text));
		background: none;
		border: 1px solid transparent;
		border-radius: 5px;
	}
	button:hover:enabled {
		background-color: var(--vscode-toolbar-hoverBackground);
		border-color: var(--vscode-contrastBorder, transparent);
	}
	button:disabled {
		cursor: default;
		opacity: 0.4;
	}
</style>
