<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import type { Snippet } from 'svelte';

	let {
		title,
		open = $bindable(),
		children
	}: { title: string; open: boolean; children: Snippet } = $props();
</script>

<!-- A collapsible section, like those of VSCode's sidebars -->
<details bind:open>
	<summary><Icon name="chevron-right" /> {title}</summary>
	<div class="content">
		{@render children()}
	</div>
</details>

<style>
	details {
		border-block-end: 1px solid
			var(--vscode-sideBarSectionHeader-border, var(--vscode-contrastBorder, transparent));
	}
	summary {
		display: flex;
		align-items: center;
		gap: 2px;
		height: 22px;
		padding-inline: 2px;
		font-size: 11px;
		font-weight: bold;
		color: var(--vscode-sideBarSectionHeader-foreground, var(--color-text));
		background-color: var(--vscode-sideBarSectionHeader-background);
		list-style: none;
	}
	details[open] > summary :global(.codicon) {
		rotate: 90deg;
	}
	.content {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 8px 12px 12px 20px;
	}
</style>
