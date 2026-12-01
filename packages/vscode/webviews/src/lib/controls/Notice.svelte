<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import type { Snippet } from 'svelte';

	let {
		kind,
		children,
		actions
	}: {
		kind: 'info' | 'warning';
		children: Snippet;
		/** Buttons */
		actions?: Snippet;
	} = $props();
</script>

<div class={['notice', kind]} role="note">
	<Icon name={kind} />
	<div class="content">
		<div>{@render children()}</div>
		{#if actions}<div class="actions">{@render actions()}</div>{/if}
	</div>
</div>

<style>
	.notice {
		display: flex;
		gap: 6px;
		padding: 6px;
		border: 1px solid;
		border-radius: 3px;
	}
	.info {
		color: var(--vscode-inputValidation-infoForeground, var(--color-text));
		background-color: var(--vscode-inputValidation-infoBackground);
		border-color: var(--vscode-inputValidation-infoBorder, transparent);
	}
	.warning {
		color: var(--vscode-inputValidation-warningForeground, var(--color-text));
		background-color: var(--vscode-inputValidation-warningBackground);
		border-color: var(--vscode-inputValidation-warningBorder, transparent);
	}
	.content {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.actions :global(button) {
		padding: 2px 8px;
		font-size: inherit;
		border-radius: 2px;
	}
</style>
