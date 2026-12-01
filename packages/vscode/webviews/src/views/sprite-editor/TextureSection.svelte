<script lang="ts">
	import Checkbox from '#lib/controls/Checkbox.svelte';
	import IconButton from '#lib/controls/IconButton.svelte';
	import Notice from '#lib/controls/Notice.svelte';
	import SelectField from '#lib/controls/SelectField.svelte';
	import type { SpriteActionMessage, SpriteInfo, SpriteProperties } from '@local-vscode/shared';

	let {
		sprite,
		properties,
		onedit,
		onaction
	}: {
		sprite: SpriteInfo;
		properties: SpriteProperties;
		onedit: (changes: Partial<SpriteProperties>) => void;
		onaction: (kind: SpriteActionMessage['kind']) => void;
	} = $props();

	let { assignment } = $derived(sprite);
	let group = $derived(properties.textureGroup);

	/** Not a valid name for a group */
	const newGroup = '+';
	let groupOptions = $derived([
		...(sprite.textureGroups.includes(group)
			? []
			: [{ value: group, label: group ? `${group} (missing)` : '(none)', disabled: true }]),
		...sprite.textureGroups.map((name) => ({ value: name, label: name })),
		{ value: newGroup, label: 'New Texture Group...' }
	]);

	const toggles = [
		{
			field: 'HTile',
			label: 'Tile Horizontally',
			title: 'Make the texture page suitable for tiling this sprite horizontally'
		},
		{
			field: 'VTile',
			label: 'Tile Vertically',
			title: 'Make the texture page suitable for tiling this sprite vertically'
		},
		{
			field: 'preMultiplyAlpha',
			label: 'Premultiply Alpha',
			title: 'Premultiply the alpha channel into the sprite frame'
		},
		{
			field: 'edgeFiltering',
			label: 'Edge Filtering',
			title: 'Merge pixels along the edge of the graphic to correct interpolation'
		}
	] as const;
</script>

{#each toggles as { field, label, title } (field)}
	<Checkbox
		{label}
		{title}
		checked={properties[field]}
		onchange={(checked) => onedit({ [field]: checked })}
	/>
{/each}

{#if assignment}
	<div class="assigned">
		<span>Group</span>
		<output name="textureGroup">{group || '(none)'}</output>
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
			but this sprite is in “{group}”.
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
		name="textureGroup"
		value={group}
		options={groupOptions}
		onchange={(name) => {
			if (name === newGroup) onaction('new-group');
			else onedit({ textureGroup: name });
		}}
	/>
{/if}
<Checkbox
	label="Separate Texture Page"
	title="Put each of the frames on its own texture page"
	checked={properties.For3D}
	onchange={(checked) => onedit({ For3D: checked })}
/>
{#if properties.For3D}
	<p class="hint">The group only applies while this is unchecked.</p>
{/if}

<style>
	.assigned {
		display: flex;
		align-items: center;
		gap: 6px;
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
	.hint {
		/* Aligned with the checkbox's label */
		margin-inline-start: 26px;
		margin-block-start: -6px;
		font-size: 0.9em;
	}
</style>
