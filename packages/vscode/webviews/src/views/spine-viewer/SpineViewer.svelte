<script lang="ts">
	import { Vscode } from '#lib/Vscode.ts';
	import type { SpineInfo } from '@local-vscode/shared';
	import { loadSpine } from './player.ts';

	const vscode = new Vscode<'spine-viewer'>();

	let sprite = $state.raw<SpineInfo>();
	/** Why the sprite's data can't be shown */
	let error = $state<string>();
	let spineLoading = $state.raw<ReturnType<typeof loadSpine>>();

	let slotNames = $derived(
		sprite?.summary.slotNames.toSorted((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())) ??
			[]
	);

	vscode.onMessage((message) => {
		if (message.kind === 'error') {
			error = message.message;
			sprite = undefined;
		} else {
			setSprite(message.sprite);
		}
	});
	vscode.postMessage({ kind: 'ready' });

	function setSprite(updated: SpineInfo) {
		error = undefined;
		sprite = updated;
		spineLoading ??= loadSpine();
	}

	if (import.meta.env.DEV && vscode.developmentMode) {
		void import('./samples.ts').then(({ sample }) => setSprite(sample.sprite));
	}
</script>

{#if error}
	<p class="error">{error}</p>
{:else if sprite}
	{@const { name, width, height, xorigin, yorigin, summary } = sprite}
	{@const { json, atlas, dataUris } = sprite}
	<main>
		<h1>{name}</h1>
		<p>Dimensions: <span class="mono"><b>{width}</b> x <b>{height}</b></span></p>
		<p>Origin: <span class="mono">(<b>{xorigin}</b>, <b>{yorigin}</b>)</span></p>
		{#if spineLoading}
			{#await spineLoading}
				<div class="player">Loading the Spine player...</div>
			{:then spine}
				<div
					class="player"
					{@attach (element) => {
						const player = new spine.SpinePlayer(element, {
							jsonUrl: json,
							atlasUrl: atlas,
							preserveDrawingBuffer: true,
							premultipliedAlpha: false,
							rawDataURIs: dataUris,
							alpha: true, // Enable player translucency
							backgroundColor: '#00000000' // Background is fully transparent
						});
						return () => player.dispose();
					}}
				></div>
			{:catch}
				<div class="error">
					<p>
						The Spine player could not be downloaded (from unpkg.com), so the animations can't be
						shown. Are you offline?
					</p>
					<button type="button" onclick={() => (spineLoading = loadSpine())}>Try Again</button>
				</div>
			{/await}
		{/if}
		<section>
			<h2>Animation Events</h2>
			<ul>
				{#each summary.animations as animation (animation.name)}
					<li>
						<b class="animation">{animation.name}</b>
						<span class="mono muted">{animation.duration}s duration</span>
						<ul>
							<!-- Events can be repeated, even at the same time -->
							{#each animation.events as event, i (i)}
								<li><b>{event.name}</b> <span class="mono muted">{event.time ?? 0}s</span></li>
							{/each}
						</ul>
					</li>
				{/each}
			</ul>
		</section>
		<section>
			<h2>Slots</h2>
			<ul>
				{#each slotNames as slotName (slotName)}
					<li><b>{slotName}</b></li>
				{/each}
			</ul>
		</section>
	</main>
{/if}

<style>
	main {
		padding-block-end: 1em;
	}
	.mono {
		font-family: var(--vscode-editor-font-family, monospace);
	}
	.muted {
		margin-inline-start: 0.5em;
		color: var(--color-text-muted);
	}
	.animation {
		font-size: 1.1rem;
	}
	.error {
		margin-block: 1em;
		color: var(--color-text-error);
	}
	.player {
		width: 720px;
		aspect-ratio: 16/9;
		max-width: 100%;
		margin-block: 1em;
	}
</style>
