import { svelte, vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

/** Each view has a `<view>.html` in this folder, and its source in `src/views/<view>` */
const views = ['igor', 'releases', 'sound-editor', 'spine-viewer', 'sprite-editor'];

export default defineConfig({
	// Relative URLs, since the extension decides where the files are served from
	base: './',
	plugins: [svelte({ configFile: false, preprocess: vitePreprocess() })],
	build: {
		outDir: 'build',
		// Webviews only ever run in VSCode's own (recent) Chromium
		target: 'esnext',
		modulePreload: { polyfill: false },
		rolldownOptions: {
			input: views.map((view) => `${view}.html`)
		}
	}
});
