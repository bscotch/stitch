<script lang="ts">
	import CaseSensitiveIcon from '#lib/icons/CaseSensitiveIcon.svelte';
	import RegexIcon from '#lib/icons/RegexIcon.svelte';
	import WholeWordIcon from '#lib/icons/WholeWordIcon.svelte';
	import SearchIcon from './icons/SearchIcon.svelte';
	import type { SearchProps } from './search.js';

	let {
		caseSensitive,
		regex,
		wholeWord,
		query,
		results,
		onchange,
		onclose
	}: SearchProps & {
		results?: HTMLElement[];
		onchange: (props: SearchProps) => void;
		onclose: () => void;
	} = $props();

	let currentResultIdx = $state(0);
	let total = $derived(results?.length || 0);
	let current = $derived(results?.length ? results[currentResultIdx] : undefined);
	let queryHistory = $state<string[]>([]);

	$effect(() => {
		results?.[currentResultIdx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
		markCurrent();
	});

	function markCurrent() {
		if (current) {
			// Remove the current class
			results?.forEach((result) => {
				delete result.dataset.current;
			});
			current.dataset.current = 'true';
		}
	}

	function goToPrior() {
		if (!results?.length) return;
		if (currentResultIdx > 0) {
			currentResultIdx--;
		} else {
			currentResultIdx = results.length - 1;
		}
		markCurrent();
	}
	function goToNext() {
		if (!results?.length) return;
		if (currentResultIdx < results.length - 1) {
			currentResultIdx++;
		} else {
			currentResultIdx = 0;
		}
		markCurrent();
	}

	let updateTimeout: NodeJS.Timeout | undefined;
	function update() {
		if (updateTimeout) {
			clearTimeout(updateTimeout);
		}
		updateTimeout = setTimeout(() => {
			onchange({ caseSensitive, regex, query, wholeWord });
			updateTimeout = undefined;
			currentResultIdx = 0;
			if (query && queryHistory.at(-1) !== query) {
				queryHistory.push(query);
			}
		}, 200);
	}
</script>

<search>
	<span class="search-field">
		<SearchIcon --icon-width="0.6em" />
		<!-- svelte-ignore a11y_autofocus -->
		<input
			autofocus
			bind:value={query}
			onkeyup={(event) => {
				if (event.key === 'Escape') {
					onclose();
				} else if (event.key === 'ArrowUp') {
					goToPrior();
				} else if (event.key === 'ArrowDown') {
					goToNext();
				} else update();
			}}
			type="text"
			placeholder="search..."
		/>
	</span>
	<span class="controls">
		<span class="search-options">
			<button
				title="Toggle Case Sensitive search"
				class={'option ' + (caseSensitive ? 'active' : 'inactive')}
				onclick={() => {
					caseSensitive = !caseSensitive;
					update();
				}}
			>
				<CaseSensitiveIcon />
			</button>
			<button
				title="Toggle Whole Word search"
				class={'option ' + (wholeWord ? 'active' : 'inactive')}
				onclick={() => {
					wholeWord = !wholeWord;
					if (wholeWord) regex = false; // wholeWord and regex are mutually exclusive
					update();
				}}
			>
				<WholeWordIcon />
			</button>
			<button
				title="Toggle Regular Expression search"
				class={'option ' + (regex ? 'active' : 'inactive')}
				onclick={() => {
					regex = !regex;
					if (regex) wholeWord = false; // wholeWord and regex are mutually exclusive
					update();
				}}
			>
				<RegexIcon />
			</button>
		</span>
		<span class="search-nav">
			{#if total && query}
				<span class="tally">{currentResultIdx + 1}/{total}</span>
			{:else}
				<span class={`tally ${query ? 'no-results' : ''}`}>0/0</span>
			{/if}
			<button disabled={!total} class="option" title="Prior Result" onclick={() => goToPrior()}>
				▲
			</button>
			<button disabled={!total} class="option" title="Next Result" onclick={() => goToNext()}>
				▼
			</button>
		</span>
	</span>
</search>

<style>
	search {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		gap: 0.25em;
		background-color: var(--color-background-widget);
		width: 100%;
		font-size: 1em;
	}
	.search-field {
		display: flex;
		align-items: center;
		gap: 0.25em;
	}
	input {
		background-color: transparent;
		border: none;
		color: inherit;
		padding-inline-start: 0.25em;
		width: 100%;
	}
	input:focus-visible {
		outline: none;
	}
	.controls {
		display: flex;
		align-items: center;
	}
	@media (width <= 360px) {
		search {
			grid-template-columns: auto;
		}
	}
	.search-options,
	.search-nav {
		display: flex;
		align-items: center;
	}
	.search-options {
		padding-inline-end: 0.2em;
		gap: 0.1em;
	}
	.search-nav button.option {
		padding-inline: 0.2em;
	}
	button.option {
		background-color: transparent;
		border: 1px solid transparent;
		color: inherit;
		padding: 0.25em 0.4em;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	button.option:hover {
		background-color: var(--vscode-toolbar-hoverBackground);
	}
	button.option.active {
		color: var(--vscode-inputOption-activeForeground);
		border-color: var(--vscode-inputOption-activeBorder, transparent);
		background-color: var(--vscode-inputOption-activeBackground);
	}
	.tally {
		font-size: 0.75em;
		padding-inline: 0.4em;
		border-inline: 1px solid var(--color-border);
		margin-inline-end: 0.2em;
	}
	.tally.no-results {
		color: var(--color-text-error);
	}
</style>
