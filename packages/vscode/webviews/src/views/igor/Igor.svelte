<script lang="ts">
	import { parseArg } from '#lib/args.ts';
	import AnglesDownIcon from '#lib/icons/AnglesDownIcon.svelte';
	import SearchIcon from '#lib/icons/SearchIcon.svelte';
	import { renderLog } from '#lib/renderLog.ts';
	import { markSearchResults, type SearchProps } from '#lib/search.ts';
	import Search from '#lib/Search.svelte';
	import { Vscode } from '#lib/Vscode.ts';
	import type {
		IgorWebviewConfig,
		IgorWebviewExtensionPostRun,
		IgorWebviewLog
	} from '@local-vscode/shared';
	import { tick } from 'svelte';

	/** Kept by VSCode, so that the latest run can still be seen after reloading the window */
	interface State {
		running?: IgorWebviewExtensionPostRun;
		exitCode?: number | null;
		logs?: IgorWebviewLog[];
	}
	const vscode = new Vscode<'igor', State>();

	interface Log extends IgorWebviewLog {
		asSearchResult?: string;
		asHtml: string;
	}

	let running = $state<IgorWebviewExtensionPostRun | undefined>(undefined);
	let exitCode = $state(null as number | null);
	let logs = $state<Log[]>([]);
	let config = $state(undefined as IgorWebviewConfig | undefined);
	let wrapLines = $state(false);
	let mainStyle = $derived.by(() => {
		let style = '';
		if (config?.fontFamily) {
			style += `--font-family: ${config.fontFamily};`;
		}
		if (config?.fontSize) {
			style += `--font-size: ${config.fontSize}px;`;
		}
		if (config?.base) {
			style += config.base;
		}
		return style;
	});

	let footer = $state(undefined as HTMLElement | undefined);

	let showSearch = $state(false);
	let search: SearchProps = $state({});
	let searchResults = $state([] as HTMLElement[]);

	let autoScroll = $state(true);
	$effect(() => {
		if (autoScroll) {
			debouncedScrollToBottom();
		}
	});

	vscode.onMessage((message) => {
		if (message.kind === 'run') {
			running = message;
			logs = [];
			exitCode = null;
			config = message.config;
			saveState();
		} else if (message.kind === 'snapshot') {
			running = message.run;
			exitCode = message.exitCode;
			config = message.run.config;
			logs = message.logs.map(styleLog);
			debouncedScrollToBottom();
			saveState();
		} else if (message.kind === 'config') {
			config = message.config;
			logs = logs.map(styleLog);
		} else if (message.kind === 'log') {
			logs.push(...message.logs.map(styleLog));
			// Auto-scroll to the bottom
			debouncedScrollToBottom();
			saveState();
		} else if (message.kind === 'exited') {
			exitCode = message.code;
			saveState();
		} else if (message.kind === 'toggle-search') {
			toggleSearch();
		} else if (message.kind === 'toggle-line-wrap') {
			wrapLines = !wrapLines;
		}
	});
	// Now that we're listening, ask for whatever we've missed
	vscode.postMessage({ kind: 'ready' });

	// Debounced, since it's saving *all* of the logs
	let saveTimeout: number | undefined;
	function saveState() {
		saveTimeout ??= window.setTimeout(() => {
			saveTimeout = undefined;
			vscode.setState({
				running,
				exitCode,
				logs: logs.map(({ kind, message }) => ({ kind, message }))
			});
		}, 500);
	}

	function styleLog({ kind, message }: IgorWebviewLog): Log {
		return { kind, message, asHtml: renderLog(message, config?.lines) };
	}

	async function loadSamples() {
		const samples = await import('./samples.js');
		running = samples.running;
		logs = samples.logs.map(styleLog);
	}

	async function onSearchChange(props: SearchProps) {
		search = props;
		logs = logs.map((log) => {
			const marked = markSearchResults(log.message, search.query, {
				ignoreCase: !search.caseSensitive,
				asRegex: search.regex,
				asWholeWord: search.wholeWord
			});
			return {
				...log,
				asSearchResult: marked.includes('<mark ') ? marked : undefined
			};
		});

		// Let the DOM update, then grab the list of nodes
		await tick();
		searchResults = [...document.querySelectorAll('mark.search-result').values()] as HTMLElement[];
	}
	function toggleSearch() {
		if (showSearch) {
			closeSearch();
		} else {
			openSearch();
		}
	}
	function openSearch() {
		showSearch = true;
		onSearchChange(search);
		// Also disable auto-scroll, since the user probably wants to scroll manually
		// while searching!
		autoScroll = false;
	}
	function closeSearch() {
		showSearch = false;
		searchResults = [];
		// Clear the asSearchResult html
		logs = logs.map((log) => {
			return {
				...log,
				asSearchResult: undefined
			};
		});
	}

	// Debounced scroll-to-bottom
	let timeout: NodeJS.Timeout | undefined;
	function debouncedScrollToBottom() {
		if (timeout || !autoScroll) {
			return;
		}
		timeout = setTimeout(() => {
			timeout = undefined;
			footer?.scrollIntoView();
		}, 100);
	}

	// Initial state

	if (!vscode.developmentMode) {
		const init = vscode.getState() || {};
		running = init.running;
		config = init.running?.config;
		logs = (init.logs || []).map(styleLog);
		exitCode = init.exitCode ?? null;
	} else if (import.meta.env.DEV) {
		loadSamples();
	}
</script>

<main style={mainStyle}>
	{#if !running}
		<p><i>Nothing is running!</i></p>
	{:else}
		{#if showSearch}
			<aside class="search">
				<Search
					{...search}
					results={searchResults}
					onchange={onSearchChange}
					onclose={closeSearch}
				/>
			</aside>
		{/if}
		<div>
			<ul class="reset">
				<li class="project-name">
					<b>Project:</b>
					{running.projectName}
				</li>
				<li>
					<b>Runtime:</b> v{running.runtimeVersion}
				</li>
				<li class="run-mode">
					<b>Mode:</b>
					{running.cleaning ? 'Clean' : 'Run'}
				</li>
			</ul>
			<details>
				<summary>Command</summary>
				<div class="command">
					<samp>{running.cmd}</samp>
					<ol class="reset args">
						{#each running.args as arg, i (i)}
							{@const parsed = parseArg(arg)}
							{#if parsed.flag}
								<li class="arg-flag">
									<samp>{parsed.flag}</samp>
								</li>
							{/if}
							{#if parsed.value}
								<li class="arg-value">
									<samp>{parsed.value}</samp>
								</li>
							{/if}
						{/each}
					</ol>
				</div>
			</details>
		</div>

		{#if logs.length === 0}
			<p><i>No logs yet...</i></p>
		{:else}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
			<ul
				class="logs reset"
				class:wrap={wrapLines}
				onclick={(e) => {
					if (e.target instanceof HTMLElement && e.target.classList.contains('asset-link')) {
						const { type, asset, event, line } = e.target.dataset as {
							type: 'scripts' | 'objects';
							asset: string;
							event: string;
							line: string;
						};
						vscode.postMessage({ kind: 'open', type, asset, event, line: parseInt(line) || 0 });
					}
				}}
			>
				{#each logs as log, i (i)}
					<li class={`log ${log.kind}`}>
						<!-- svelte-ignore a11y_consider_explicit_label -->
						<a href={`#log-${i}`}></a>
						<!-- Escaped by `renderLog` and `markSearchResults`, which add our own styling/link/mark tags -->
						<!-- eslint-disable-next-line svelte/no-at-html-tags -->
						<pre>{@html log.asSearchResult ?? log.asHtml}</pre>
					</li>
				{/each}
			</ul>
			<aside class="sticky-footer-actions">
				{#if vscode.developmentMode}
					<button
						type="button"
						class={showSearch ? 'primary' : 'secondary'}
						title={showSearch ? 'Close search' : 'Open search'}
						onclick={() => toggleSearch()}
					>
						<SearchIcon />
					</button>
				{/if}
				<button
					type="button"
					class={autoScroll ? 'primary' : 'secondary'}
					title={autoScroll ? 'Disable auto-scroll' : 'Enable auto-scroll'}
					onclick={() => (autoScroll = !autoScroll)}
				>
					<AnglesDownIcon />
				</button>
			</aside>
			<footer bind:this={footer}>
				{#if exitCode !== null}
					<p>
						<em>Process exited with code {exitCode}</em>
					</p>
				{/if}
			</footer>
		{/if}
	{/if}
</main>

<style>
	main {
		/* The defaults (overridden by the config, via the style attribute) */
		--font-family: var(--vscode-editor-font-family, monospace);
	}
	main,
	samp {
		font-family: var(--font-family);
		font-size: var(--font-size);
	}
	aside.search {
		position: sticky;
		top: 0;
		padding-block: 0.25em;
		background-color: var(--color-background-widget);
		border-bottom: 1px solid var(--color-border);
	}
	details .command {
		margin-inline-start: 0.5em;
		border: 1px solid var(--color-border);
		padding: 0.25em 0.4em;
	}
	.arg-flag {
		color: var(--color-text-muted);
	}
	.arg-value {
		padding-left: 1em;
	}
	.log.stderr {
		color: var(--color-text-error);
	}
	li {
		/* word-break: break-all; */
		overflow-wrap: break-word;
	}
	li.log {
		border-left: 1px solid var(--color-text-muted);
		padding-left: 0.5em;
		margin-block: 0.1em;
	}
	li.log > pre {
		font-family: inherit;
		margin: 0;
		padding: 0;
	}
	ul.logs.wrap pre {
		white-space: pre-wrap;
	}
	li.log:hover {
		border-color: var(--color-text);
	}
	:global(.hoverable:hover) {
		cursor: pointer;
		text-decoration: underline;
	}
	aside.sticky-footer-actions {
		/* Should be absolutely positioned in the bottom-right corner */
		position: fixed;
		bottom: 0.25em;
		right: 0.25em;
		display: flex;
		gap: 0.25em;
	}
	aside.sticky-footer-actions button {
		padding: 0.25em 0.5em;
		height: 2.25em;
		width: 2.5em;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	footer {
		/* Add a little extra space to allow room for absolute
		buttons etc */
		margin-block-start: 2em;
	}
</style>
