<script lang="ts">
	import { Vscode } from '#lib/Vscode.ts';
	import type { ReleasesMessage } from '@local-vscode/shared';

	const vscode = new Vscode<'releases'>();

	let data = $state.raw<ReleasesMessage>();

	vscode.onMessage((message) => {
		data = message;
	});
	vscode.postMessage({ kind: 'ready' });

	if (import.meta.env.DEV && vscode.developmentMode) {
		void import('./samples.ts').then(({ sample }) => (data = sample));
	}
</script>

<main>
	<h1>GameMaker Version Picker</h1>
	<p>
		<i>
			Compiled from GameMaker's release feeds. Runtime pairings are inferred, so they may
			occasionally be wrong.
		</i>
	</p>
	{#if !data}
		<p>Loading...</p>
	{:else}
		<section class="channels">
			<ul
				class="reset"
				aria-label="GameMaker Release channels (specified in settings) and their color-coding in this view."
			>
				{#each data.channels as channel (channel)}
					<li class="channel" data-channel={channel}>{channel}</li>
				{/each}
			</ul>
			<button
				type="button"
				class="secondary"
				onclick={() => vscode.postMessage({ kind: 'open-channels-setting' })}
			>
				Change channels...
			</button>
		</section>
		<ol class="reset">
			{#each data.releases as release (release.version)}
				<li class="release">
					<h2>
						<!-- Color-code by the most stable channel -->
						<span class="channel" data-channel={release.channels[0]}>{release.version}</span>
						{release.usedBy.length ? '🌟' : ''} (IDE)
					</h2>
					<p class="muted">
						{release.runtimeVersion} (Runtime) ·
						<time datetime={release.publishedAt}>
							{new Date(release.publishedAt).toLocaleDateString()}
						</time>
					</p>
					{#if release.usedBy.length}
						<p><b>Used By:</b> {release.usedBy.join(', ')}</p>
					{/if}
					{#if release.canUse}
						<button
							type="button"
							class="secondary"
							onclick={() => vscode.postMessage({ kind: 'set-version', version: release.version })}
						>
							Use this version
						</button>
					{/if}
				</li>
			{:else}
				<li>There are no releases in these channels.</li>
			{/each}
		</ol>
	{/if}
</main>

<style>
	main {
		padding-block-end: 1em;
	}
	h2 {
		font-size: 1.15em;
	}
	p {
		margin-block: 0.4em;
	}
	.muted {
		color: var(--color-text-muted);
	}
	button {
		padding: 0.25em 0.6em;
	}
	.channels {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75em;
		margin-block: 1em 1.5em;
	}
	.channels ul {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4em;
	}
	.channel {
		padding-inline: 0.5em;
		border-radius: 0.75em;
		color: black;
		font-weight: bold;
		background-color: var(--channel-color, rgb(169, 169, 169));
	}
	.channels .channel {
		padding-inline: 0.6em;
	}
	[data-channel='lts2026'] {
		--channel-color: #ff8652;
	}
	[data-channel='lts2022'] {
		--channel-color: #ffb38f;
	}
	[data-channel='monthly'] {
		--channel-color: #ae89ff;
	}
	[data-channel='beta'] {
		--channel-color: #569cff;
	}
	.release {
		margin-block-end: 1.5em;
	}
</style>
