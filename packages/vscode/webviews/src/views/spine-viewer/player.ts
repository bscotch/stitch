import type { SpinePlayer, SpinePlayerConfig } from '@esotericsoftware/spine-player';
import { spinePlayer } from '@local-vscode/shared/spinePlayer';

export type { SpinePlayer };
type SpineApi = {
	SpinePlayer: new (parent: HTMLElement, config: SpinePlayerConfig) => SpinePlayer;
};

let loading: Promise<SpineApi> | undefined;

/** Load the Spine player from its CDN (if it isn't already) */
export function loadSpine(): Promise<SpineApi> {
	loading ??= (async () => {
		const style = document.createElement('link');
		style.rel = 'stylesheet';
		style.href = spinePlayer.style.url;
		const script = document.createElement('script');
		script.src = spinePlayer.script.url;
		await Promise.all([
			load(style, spinePlayer.style.integrity),
			load(script, spinePlayer.script.integrity)
		]);
		return (window as unknown as { spine: SpineApi }).spine;
	})();
	// So that it can be tried again
	loading.catch(() => (loading = undefined));
	return loading;
}

function load(element: HTMLLinkElement | HTMLScriptElement, integrity: string) {
	element.integrity = integrity;
	element.crossOrigin = 'anonymous';
	return new Promise((resolve, reject) => {
		element.onload = resolve;
		element.onerror = () => {
			element.remove();
			reject(new Error('The Spine player could not be downloaded.'));
		};
		document.head.append(element);
	});
}
