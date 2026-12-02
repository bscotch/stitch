<script lang="ts">
	import Checkbox from '#lib/controls/Checkbox.svelte';
	import GroupField from '#lib/GroupField.svelte';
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

<GroupField
	kind="Texture"
	assetKind="sprite"
	name="textureGroup"
	group={properties.textureGroup}
	groups={sprite.textureGroups}
	assignment={sprite.assignment}
	onchange={(textureGroup) => onedit({ textureGroup })}
	{onaction}
/>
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
	.hint {
		margin: 0;
		color: var(--color-text-muted);
		overflow-wrap: anywhere;
		/* Aligned with the checkbox's label */
		margin-inline-start: 26px;
		margin-block-start: -6px;
		font-size: 0.9em;
	}
</style>
