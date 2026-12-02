<script lang="ts">
	import IconButton from '#lib/controls/IconButton.svelte';
	import Notice from '#lib/controls/Notice.svelte';
	import type { SoundInfo } from '@local-vscode/shared';
	import { computePeaks, formatSize, formatTime, peaksPath, type Peaks } from './audio.ts';

	let {
		file,
		volume
	}: {
		file: NonNullable<SoundInfo['file']>;
		/** The volume to play it at, from 0 to 1 */
		volume: number;
	} = $props();

	/** How many bars the waveform has (it's stretched to fit) */
	const bars = 1000;
	/** How far the arrow keys move the playhead, in seconds */
	const seekStep = 5;

	let audio = $state<HTMLAudioElement>();
	let paused = $state(true);
	let currentTime = $state(0);
	let duration = $state(0);
	let looping = $state(false);
	let playError = $state(false);

	let waveform = $state.raw<
		{ status: 'loading' | 'error' } | { status: 'loaded'; peaks: Peaks; channels: number }
	>();

	/**
	 * (A string, so that the waveform is only reloaded when the file changes, not
	 * whenever the sound is sent again)
	 */
	let url = $derived(file.url);
	let progress = $derived(duration ? Math.min(currentTime / duration, 1) : 0);
	let path = $derived(waveform?.status === 'loaded' ? peaksPath(waveform.peaks) : '');
	let extension = $derived(file.name.match(/\.([^.]+)$/)?.[1].toUpperCase());

	// Load the waveform of the current file
	$effect(() => {
		const aborter = new AbortController();
		waveform = { status: 'loading' };
		void loadWaveform(url, aborter.signal).then(
			(loaded) => {
				if (!aborter.signal.aborted) waveform = { status: 'loaded', ...loaded };
			},
			(error) => {
				if (aborter.signal.aborted) return;
				console.error(error);
				waveform = { status: 'error' };
			}
		);
		return () => aborter.abort();
	});

	async function loadWaveform(url: string, signal: AbortSignal) {
		const response = await fetch(url, { signal });
		if (!response.ok) throw new Error(`Could not load ${url}: ${response.status}`);
		const data = await response.arrayBuffer();
		const context = new OfflineAudioContext(1, 1, 44100);
		const buffer = await context.decodeAudioData(data);
		const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
			buffer.getChannelData(i)
		);
		return { peaks: computePeaks(channels, bars), channels: buffer.numberOfChannels };
	}

	function togglePlay() {
		if (!audio) return;
		if (audio.paused) void audio.play().catch(() => (playError = true));
		else audio.pause();
	}

	function seek(time: number) {
		if (!audio || !duration) return;
		audio.currentTime = Math.min(Math.max(time, 0), duration);
	}

	function seekToPointer(event: PointerEvent) {
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		seek(((event.clientX - rect.left) / rect.width) * duration);
	}

	function onkeydown(event: KeyboardEvent) {
		const target = event.target as HTMLElement | null;
		if (event.key !== ' ' || target?.closest('input, select, textarea, button')) return;
		event.preventDefault();
		togglePlay();
	}
</script>

<svelte:window {onkeydown} />

<!-- (Playback uses the sound's volume, so that changes to it can be heard) -->
<audio
	bind:this={audio}
	bind:paused
	bind:currentTime
	bind:duration
	{@attach (element) => {
		element.volume = volume;
	}}
	src={url}
	loop={looping}
	preload="auto"
	onerror={() => (playError = true)}
	onloadstart={() => (playError = false)}
></audio>

<section class="player" aria-label="Player">
	<div
		class="waveform"
		role="slider"
		tabindex="0"
		aria-label="Playback position"
		aria-valuemin={0}
		aria-valuemax={Math.round(duration * 100) / 100}
		aria-valuenow={Math.round(currentTime * 100) / 100}
		aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`}
		onpointerdown={(event) => {
			if (event.button !== 0) return;
			event.currentTarget.setPointerCapture(event.pointerId);
			seekToPointer(event);
		}}
		onpointermove={(event) => {
			if (event.currentTarget.hasPointerCapture(event.pointerId)) seekToPointer(event);
		}}
		onkeydown={(event) => {
			const moves: Record<string, number> = {
				ArrowLeft: currentTime - seekStep,
				ArrowRight: currentTime + seekStep,
				Home: 0,
				End: duration
			};
			if (!(event.key in moves)) return;
			event.preventDefault();
			seek(moves[event.key]);
		}}
	>
		{#if waveform?.status === 'loaded'}
			<svg viewBox={`0 -1 ${waveform.peaks.min.length} 2`} preserveAspectRatio="none">
				<path class="unplayed" d={path} />
				<path class="played" d={path} style:clip-path={`inset(0 ${100 - progress * 100}% 0 0)`} />
			</svg>
		{:else}
			<p class="status">
				{waveform?.status === 'error' ? "The waveform can't be shown for this file." : 'Loading…'}
			</p>
		{/if}
		<div class="playhead" style:left={`${progress * 100}%`}></div>
	</div>

	<div class="transport">
		<div class="buttons">
			<IconButton
				icon={paused ? 'play' : 'debug-pause'}
				label={paused ? 'Play (Space)' : 'Pause (Space)'}
				disabled={playError}
				onclick={togglePlay}
			/>
			<IconButton
				icon="debug-restart"
				label="Back to Start"
				disabled={playError}
				onclick={() => seek(0)}
			/>
			<IconButton icon="sync" label="Loop" pressed={looping} onclick={() => (looping = !looping)} />
		</div>
		<span class="time">
			{formatTime(currentTime)} / {formatTime(duration)}
		</span>
		<span class="details muted">
			{[
				extension,
				formatSize(file.size),
				waveform?.status === 'loaded' &&
					(waveform.channels === 1
						? 'Mono'
						: waveform.channels === 2
							? 'Stereo'
							: `${waveform.channels} channels`)
			]
				.filter(Boolean)
				.join(' · ')}
		</span>
	</div>

	{#if playError}
		<Notice kind="warning">VSCode can't play “{file.name}”.</Notice>
	{/if}
</section>

<style>
	.player {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.waveform {
		position: relative;
		height: 160px;
		overflow: hidden;
		background-color: var(--vscode-editorWidget-background, transparent);
		border: 1px solid var(--color-editor-border);
		border-radius: 3px;
		cursor: pointer;
		touch-action: none;
	}
	svg {
		display: block;
		width: 100%;
		height: 100%;
	}
	path {
		/* (Bars are thinner than a pixel when there are many of them) */
		shape-rendering: crispEdges;
	}
	.unplayed {
		fill: var(--vscode-descriptionForeground);
		opacity: 0.5;
	}
	.played {
		fill: var(--vscode-charts-blue, var(--vscode-textLink-foreground));
	}
	.status {
		display: grid;
		place-content: center;
		height: 100%;
		margin: 0;
		color: var(--color-text-muted);
	}
	.playhead {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 1px;
		background-color: var(--vscode-editorCursor-foreground, var(--color-text));
		pointer-events: none;
	}
	.transport {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 16px;
	}
	.buttons {
		display: flex;
		gap: 2px;
	}
	.time {
		font-variant-numeric: tabular-nums;
	}
	.details {
		margin-inline-start: auto;
	}
	.muted {
		color: var(--color-text-muted);
	}
</style>
