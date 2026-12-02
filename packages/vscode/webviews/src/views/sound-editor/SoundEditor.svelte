<script lang="ts">
	import IconButton from '#lib/controls/IconButton.svelte';
	import Notice from '#lib/controls/Notice.svelte';
	import Section from '#lib/controls/Section.svelte';
	import SliderField from '#lib/controls/SliderField.svelte';
	import TextField from '#lib/controls/TextField.svelte';
	import { Vscode } from '#lib/Vscode.ts';
	import type {
		SoundActionMessage,
		SoundInfo,
		SoundMessage,
		SoundProperties
	} from '@local-vscode/shared';
	import GroupField from '#lib/GroupField.svelte';
	import Choice from './Choice.svelte';
	import {
		bitDepthOptions,
		channelOptions,
		compressionOptions,
		conversionOptions,
		findInapplicable,
		qualityOptions,
		sampleRateOptions
	} from './options.ts';
	import Player from './Player.svelte';

	interface OpenSections {
		attributes: boolean;
		target: boolean;
		group: boolean;
		export: boolean;
	}

	const vscode = new Vscode<'sound-editor', { open: OpenSections }>();

	let sound = $state.raw<SoundInfo>();

	/** Changes made here, until the extension has saved them */
	let unsaved = $state.raw<Partial<SoundProperties>>({});
	let unsavedEdit: number | undefined;
	let nextEdit = Date.now();
	/** The volume while its slider is being dragged */
	let draggedVolume = $state<number>();

	let open = $state<OpenSections>(
		vscode.getState()?.open ?? { attributes: true, target: true, group: true, export: false }
	);

	let properties = $derived(sound && { ...sound.properties, ...unsaved });
	let inapplicable = $derived(properties ? findInapplicable(properties, sound?.file?.name) : {});
	let isSupported = (field: keyof SoundProperties) => !sound?.unsupported.includes(field);

	vscode.onMessage(setSound);
	vscode.postMessage({ kind: 'ready' });

	function setSound({ sound: updated, savedEdit }: SoundMessage) {
		const isOther = sound?.name !== updated.name;
		// (If it's not for the latest change, that one is yet to be saved)
		if (isOther || savedEdit === unsavedEdit) {
			unsaved = {};
			unsavedEdit = undefined;
		}
		if (isOther) draggedVolume = undefined;
		sound = updated;
	}

	function edit(changes: Partial<SoundProperties>) {
		if (!sound) return;
		unsaved = { ...unsaved, ...changes };
		unsavedEdit = nextEdit++;
		vscode.postMessage({ kind: 'edit', edit: unsavedEdit, name: sound.name, changes });
	}

	function act(kind: SoundActionMessage['kind']) {
		if (sound) vscode.postMessage({ kind, name: sound.name });
	}

	function setOpen(section: keyof OpenSections, isOpen: boolean) {
		if (open[section] === isOpen) return;
		open[section] = isOpen;
		vscode.setState({ open: $state.snapshot(open) });
	}

	if (import.meta.env.DEV && vscode.developmentMode) {
		void import('./samples.ts').then(({ addSamplePicker }) => addSamplePicker(setSound));
	}
</script>

{#if sound && properties}
	<main>
		<header>
			<h1>{sound.name}</h1>
			<IconButton icon="list-tree" label="Reveal in Resource Tree" onclick={() => act('reveal')} />
			{#if sound.file}
				<IconButton
					icon="folder-opened"
					label="Reveal Audio File in File Explorer"
					onclick={() => act('reveal-file')}
				/>
			{/if}
		</header>
		<div class="panes">
			<aside>
				<Section
					title="Attributes"
					bind:open={() => open.attributes, (v) => setOpen('attributes', v)}
				>
					<SliderField
						label="Volume"
						name="volume"
						min={0}
						max={1}
						step={0.01}
						value={draggedVolume ?? properties.volume}
						oninput={(volume) => (draggedVolume = volume)}
						onchange={(volume) => {
							draggedVolume = undefined;
							edit({ volume });
						}}
					/>
					<Choice
						label="Compression"
						name="compression"
						value={properties.compression}
						options={compressionOptions}
						onchange={(compression) => edit({ compression })}
					/>
					<Choice
						label="Conversion"
						name="conversionMode"
						value={properties.conversionMode}
						options={conversionOptions}
						inapplicable={inapplicable.conversionMode}
						onchange={(conversionMode) => edit({ conversionMode })}
					/>
				</Section>
				<Section title="Target Options" bind:open={() => open.target, (v) => setOpen('target', v)}>
					<Choice
						label="Channels"
						name="channelFormat"
						value={properties.channelFormat}
						options={channelOptions}
						onchange={(channelFormat) => edit({ channelFormat })}
					/>
					<Choice
						label="Sample Rate"
						name="sampleRate"
						value={properties.sampleRate}
						options={sampleRateOptions}
						onchange={(sampleRate) => edit({ sampleRate })}
					/>
					<Choice
						label="Bit Depth"
						name="bitDepth"
						value={properties.bitDepth}
						options={bitDepthOptions}
						inapplicable={inapplicable.bitDepth}
						onchange={(bitDepth) => edit({ bitDepth })}
					/>
					{#if isSupported('compressionQuality')}
						<Choice
							label="Quality"
							name="compressionQuality"
							value={properties.compressionQuality}
							options={qualityOptions}
							inapplicable={inapplicable.compressionQuality}
							onchange={(compressionQuality) => edit({ compressionQuality })}
						/>
					{/if}
				</Section>
				<Section title="Audio Group" bind:open={() => open.group, (v) => setOpen('group', v)}>
					<GroupField
						kind="Audio"
						assetKind="sound"
						name="audioGroup"
						group={properties.audioGroup}
						groups={sound.audioGroups}
						assignment={sound.assignment}
						onchange={(audioGroup) => edit({ audioGroup })}
						onaction={act}
					/>
					{#if inapplicable.audioGroup}
						<p class="hint">{inapplicable.audioGroup}</p>
					{/if}
				</Section>
				{#if isSupported('exportDir')}
					<Section title="Export" bind:open={() => open.export, (v) => setOpen('export', v)}>
						<TextField
							label="Directory"
							name="exportDir"
							placeholder="(The game's root folder)"
							value={properties.exportDir}
							onchange={(exportDir) => edit({ exportDir: exportDir.trim() })}
						/>
						<p class="hint">
							Where the sound's file goes, relative to the game's folder. Its audio group's export
							directory takes priority over this one.
						</p>
					</Section>
				{/if}
			</aside>
			<div class="content">
				{#if sound.file}
					<Player file={sound.file} volume={draggedVolume ?? properties.volume} />
				{:else}
					<Notice kind="warning">This sound doesn't have an audio file.</Notice>
				{/if}
			</div>
		</div>
	</main>
{/if}

<style>
	/* (Overrides the padding that VSCode adds) */
	:global(html body) {
		margin: 0;
		padding: 0;
	}
	main {
		--color-editor-border: var(--vscode-panel-border, var(--color-border));
		display: flex;
		flex-direction: column;
		height: 100vh;
		container-type: inline-size;
	}
	header {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 35px;
		padding: 5px 12px;
		border-block-end: 1px solid var(--color-editor-border);
	}
	h1 {
		margin: 0;
		font-size: inherit;
		overflow-wrap: anywhere;
	}
	.panes {
		flex: 1;
		display: flex;
		min-height: 0;
	}
	aside {
		--label-width: 92px;
		flex: none;
		width: 300px;
		overflow-y: auto;
		background-color: var(--vscode-sideBar-background);
		border-inline-end: 1px solid var(--color-editor-border);
	}
	.hint {
		margin: 0;
		font-size: 0.9em;
		color: var(--color-text-muted);
	}
	.content {
		flex: 1;
		min-width: 0;
		padding: 16px;
		overflow: auto;
	}
	@container (max-width: 600px) {
		.panes {
			flex-direction: column-reverse;
			justify-content: flex-end;
			overflow-y: auto;
		}
		aside {
			width: auto;
			overflow: visible;
			border-inline-end: none;
			border-block-start: 1px solid var(--color-editor-border);
		}
		.content {
			flex: none;
		}
	}
</style>
