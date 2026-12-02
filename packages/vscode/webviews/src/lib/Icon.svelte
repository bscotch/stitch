<script lang="ts" module>
	/** The VSCode icons in use (see https://microsoft.github.io/vscode-codicons/dist/codicon.html) */
	export type IconName =
		| 'chevron-right'
		| 'debug-pause'
		| 'debug-restart'
		| 'discard'
		| 'folder-opened'
		| 'go-to-file'
		| 'info'
		| 'list-tree'
		| 'play'
		| 'sync'
		| 'warning'
		| 'zoom-in'
		| 'zoom-out';
</script>

<script lang="ts">
	import '@vscode/codicons/dist/codicon.css';

	let { name }: { name: IconName } = $props();
</script>

<span class={['codicon', `codicon-${name}`]} aria-hidden="true"></span>
