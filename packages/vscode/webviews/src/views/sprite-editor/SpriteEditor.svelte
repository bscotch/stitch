<script lang="ts">
	import { Vscode } from '#lib/Vscode.ts';
	import type { SpriteInfo, SpriteMessage } from '@local-vscode/shared';
	import { clampOrigin, originFromPoint, originPresets, type Origin } from './origin.ts';

	const vscode = new Vscode<'sprite-editor'>();

	let sprite = $state<SpriteInfo>();
	let presets = $derived(sprite ? originPresets(sprite) : []);

	/** The latest change made here, until the extension has saved it */
	let unsavedEdit: number | undefined;
	let nextEdit = Date.now();

	vscode.onMessage(setSprite);
	vscode.postMessage({ kind: 'ready' });

	function setSprite({ sprite: updated, savedEdit }: SpriteMessage) {
		if (unsavedEdit !== undefined && sprite?.name === updated.name && savedEdit !== unsavedEdit) {
			// The sprite's files changed, but we've made changes since then
			const { xorigin, yorigin, zoom } = sprite;
			sprite = { ...updated, xorigin, yorigin, zoom };
			return;
		}
		unsavedEdit = undefined;
		sprite = updated;
	}

	function edit(changes: Partial<Origin & { zoom: number }>) {
		if (!sprite) return;
		Object.assign(sprite, changes);
		unsavedEdit = nextEdit++;
		const { name, xorigin, yorigin, zoom } = sprite;
		vscode.postMessage({ kind: 'edit', edit: unsavedEdit, name, xorigin, yorigin, zoom });
	}

	function setOriginFromPointer(event: PointerEvent & { currentTarget: HTMLElement }) {
		if (!sprite || !(event.buttons & 1)) return;
		// Keep following the pointer while it's dragged outside of the image
		event.currentTarget.setPointerCapture(event.pointerId);
		const origin = originFromPoint(
			{ x: event.clientX, y: event.clientY },
			event.currentTarget.getBoundingClientRect(),
			sprite
		);
		if (origin.xorigin === sprite.xorigin && origin.yorigin === sprite.yorigin) return;
		edit(origin);
	}

	function setOriginFromInput(input: HTMLInputElement, name: keyof Origin, size: number) {
		if (!sprite) return;
		if (Number.isFinite(input.valueAsNumber)) {
			edit({ [name]: clampOrigin(input.valueAsNumber, size) });
		}
		// The input may not have the value that was actually used
		input.value = `${sprite[name]}`;
	}

	function setZoom(input: HTMLInputElement) {
		if (!sprite) return;
		if (Number.isFinite(input.valueAsNumber)) {
			edit({ zoom: Math.max(input.valueAsNumber, 0.1) });
		}
		input.value = sprite.zoom.toFixed(1);
	}

	function setOriginFromPreset(select: HTMLSelectElement) {
		const preset = presets.find((p) => p.name === select.value);
		if (preset) edit({ xorigin: preset.xorigin, yorigin: preset.yorigin });
		select.value = '';
	}

	if (import.meta.env.DEV && vscode.developmentMode) {
		void import('./samples.ts').then(({ sample }) => setSprite(sample));
	}
</script>

{#if sprite}
	{@const { width, height, xorigin, yorigin } = sprite}
	<main style:--sprite-width={width} style:--zoom={sprite.zoom}>
		<h1>{sprite.name}</h1>
		<p>Dimensions: <span class="dims"><b>{width}</b> x <b>{height}</b></span></p>
		<section>
			<h2>Origin</h2>
			<div class="fields">
				<select aria-label="Origin presets" onchange={(e) => setOriginFromPreset(e.currentTarget)}>
					<option value="">Set to...</option>
					{#each presets as preset (preset.name)}
						<option>{preset.name}</option>
					{/each}
				</select>
				<label>
					xorigin
					<input
						name="xorigin"
						type="number"
						step="1"
						min="0"
						max={width - 1}
						value={xorigin}
						onchange={(e) => setOriginFromInput(e.currentTarget, 'xorigin', width)}
					/>
				</label>
				<label>
					yorigin
					<input
						name="yorigin"
						type="number"
						step="1"
						min="0"
						max={height - 1}
						value={yorigin}
						onchange={(e) => setOriginFromInput(e.currentTarget, 'yorigin', height)}
					/>
				</label>
				<label>
					zoom
					<input
						name="zoom"
						type="number"
						step="0.1"
						min="0.1"
						value={sprite.zoom.toFixed(1)}
						onchange={(e) => setZoom(e.currentTarget)}
					/>
				</label>
			</div>
		</section>
		<ol class="reset frames">
			{#each sprite.frameUrls as url (url)}
				<!-- The origin can also be set with the inputs, for keyboards etc. -->
				<li class="frame" onpointerdown={setOriginFromPointer} onpointermove={setOriginFromPointer}>
					<img src={url} alt="" draggable="false" style:aspect-ratio="{width} / {height}" />
					<!-- As percentages, so that this is right however large the image ends up being -->
					<div
						class="crosshair"
						style:left="{(xorigin / width) * 100}%"
						style:top="{(yorigin / height) * 100}%"
					></div>
				</li>
			{/each}
		</ol>
	</main>
{/if}

<style>
	main {
		padding-block-end: 1em;
	}
	.dims {
		font-family: var(--vscode-editor-font-family, monospace);
	}
	.fields {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75em;
		margin-block: 0.5em 1.5em;
	}
	.frames {
		display: flex;
		flex-wrap: wrap;
		gap: 1em;
	}
	.frames .frame {
		position: relative;
		/* So that the crosshair can be sized based on the displayed size of the image */
		container-type: inline-size;
		width: calc(1px * var(--sprite-width) * var(--zoom));
		max-width: 100%;
		cursor: pointer;
		user-select: none;
		touch-action: none;
		/* Not a border, since that would offset the image from its box */
		outline: 1px solid var(--vscode-descriptionForeground);
	}
	img {
		display: block;
		width: 100%;
	}
	.crosshair {
		/* The displayed size of one sprite pixel */
		--pixel: calc(100cqw / var(--sprite-width));
		/* Keep the crosshair visible when zoomed out */
		--stroke: max(1px, var(--pixel));
		--size: calc(3 * var(--stroke));
		--offset: calc((var(--pixel) - var(--size)) / 2);
		position: absolute;
		width: var(--size);
		height: var(--size);
		transform: translate(var(--offset), var(--offset));
		border: var(--stroke) solid red;
		pointer-events: none;
	}
</style>
