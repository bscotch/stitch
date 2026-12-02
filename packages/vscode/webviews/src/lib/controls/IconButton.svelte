<script lang="ts">
	import Icon, { type IconName } from '#lib/Icon.svelte';

	let {
		icon,
		label,
		disabled = false,
		pressed,
		onclick
	}: {
		icon: IconName;
		/** Also the tooltip */
		label: string;
		disabled?: boolean;
		/** For buttons that toggle something */
		pressed?: boolean;
		onclick: () => void;
	} = $props();
</script>

<button type="button" title={label} aria-label={label} aria-pressed={pressed} {disabled} {onclick}>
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
	button[aria-pressed='true'] {
		color: var(--vscode-inputOption-activeForeground, var(--color-text));
		background-color: var(--vscode-inputOption-activeBackground);
		border-color: var(--vscode-inputOption-activeBorder, transparent);
	}
	button:disabled {
		cursor: default;
		opacity: 0.4;
	}
</style>
