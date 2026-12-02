<script lang="ts">
	import IconButton from '#lib/controls/IconButton.svelte';
	import Notice from '#lib/controls/Notice.svelte';
	import SelectField from '#lib/controls/SelectField.svelte';
	import type { AssetEditorAction } from '@local-vscode/shared';

	/** The texture or audio group of an asset (a sprite or a sound) */
	let {
		kind,
		assetKind,
		name,
		group,
		groups,
		assignment,
		onchange,
		onaction
	}: {
		kind: 'Texture' | 'Audio';
		assetKind: 'sprite' | 'sound';
		/** For the form field */
		name: string;
		/** The name of the asset's group */
		group: string;
		/** The names of the project's groups */
		groups: string[];
		/** The group assigned by the Stitch config, if any */
		assignment: { folder: string; group: string } | undefined;
		onchange: (group: string) => void;
		onaction: (kind: AssetEditorAction) => void;
	} = $props();

	/** Not a valid name for a group */
	const newGroup = '+';
	let options = $derived([
		...(groups.includes(group)
			? []
			: [{ value: group, label: group ? `${group} (missing)` : '(none)', disabled: true }]),
		...groups.map((name) => ({ value: name, label: name })),
		{ value: newGroup, label: `New ${kind} Group...` }
	]);
</script>

{#if assignment}
	<div class="assigned">
		<span>Group</span>
		<output {name}>{group || '(none)'}</output>
		<IconButton
			icon="go-to-file"
			label="Show Assignment in Stitch Config"
			onclick={() => onaction('open-assignment')}
		/>
	</div>
	{#if assignment.group === group}
		<p>Assigned by the Stitch config, for the folder “{assignment.folder}”.</p>
	{:else}
		<Notice kind="warning">
			The Stitch config assigns the folder “{assignment.folder}” to the group “{assignment.group}”,
			but this {assetKind} is in “{group}”.
			{#snippet actions()}
				<button type="button" onclick={() => onaction('fix-group')}>
					Move to {assignment.group}
				</button>
			{/snippet}
		</Notice>
	{/if}
{:else}
	<SelectField
		label="Group"
		{name}
		value={group}
		{options}
		onchange={(chosen) => {
			if (chosen === newGroup) onaction('new-group');
			else onchange(chosen);
		}}
	/>
{/if}

<style>
	.assigned {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.assigned span {
		flex: none;
		width: var(--label-width, auto);
	}
	output {
		min-width: 0;
		font-weight: bold;
		overflow-wrap: anywhere;
	}
	p {
		margin: 0;
		color: var(--color-text-muted);
		overflow-wrap: anywhere;
	}
</style>
