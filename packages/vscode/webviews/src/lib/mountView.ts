import { mount, type Component } from 'svelte';
import '../styles/app.css';

/** Render a view as the page's whole content */
export function mountView(view: Component) {
	if (import.meta.env.DEV) {
		// In a regular browser, so VSCode isn't providing its theme
		void import('./dev/theme.ts');
	}
	mount(view, { target: document.body });
}
