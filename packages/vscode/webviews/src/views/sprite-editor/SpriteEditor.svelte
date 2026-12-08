<script lang="ts">
	import Section from '#lib/controls/Section.svelte';
	import { Vscode } from '#lib/Vscode.ts';
	import type {
		SpriteActionMessage,
		SpriteBounds,
		SpriteInfo,
		SpriteMessage,
		SpriteProperties
	} from '@local-vscode/shared';
	import { devicePixelRatio } from 'svelte/reactivity/window';
	import CollisionSection from './CollisionSection.svelte';
	import Frames from './Frames.svelte';
	import { clampBounds, fullBounds, maskModes, maskTypes, sameBounds } from './mask.ts';
	import { customOrigin, type Pixel } from './origin.ts';
	import OriginSection from './OriginSection.svelte';
	import TextureSection from './TextureSection.svelte';
	import Toolbar from './Toolbar.svelte';
	import { effectiveZoom, wheelZoom } from './zoom.ts';

	interface OpenSections {
		origin: boolean;
		texture: boolean;
		collision: boolean;
	}

	const vscode = new Vscode<'sprite-editor', { open: OpenSections }>();

	let sprite = $state.raw<SpriteInfo>();

	/** Changes made here, until the extension has saved them */
	let unsaved = $state.raw<Partial<SpriteProperties>>({});
	let unsavedEdit: number | undefined;
	/** A change of the zoom made here, until the extension has saved it */
	let unsavedZoom = $state.raw<{ edit: number; zoom: number | null }>();
	let nextEdit = Date.now();
	/** The mask while it's being dragged */
	let draggedBounds = $state.raw<SpriteBounds>();
	/** The sprite pixel that the pointer is over */
	let hovered = $state.raw<Pixel>();

	let open = $state<OpenSections>(
		vscode.getState()?.open ?? { origin: true, texture: true, collision: false }
	);

	let properties = $derived(sprite && { ...sprite.properties, ...unsaved });

	/** The width of the space for frames */
	let availableWidth = $state(0);
	/** Affected by the scaling of the screen, and by VSCode's zoom level */
	let pixelRatio = $derived(devicePixelRatio.current ?? 1);
	let chosenZoom = $derived(unsavedZoom ? unsavedZoom.zoom : (sprite?.zoom ?? null));
	let zoom = $derived(
		sprite
			? effectiveZoom({
					zoom: chosenZoom,
					spriteWidth: sprite.width,
					initialWidths: sprite.initialWidths,
					availableWidth,
					pixelRatio
				})
			: 1
	);

	let bounds = $derived.by(() => {
		if (!sprite || !properties) return undefined;
		if (properties.bboxMode === maskModes.fullImage) return fullBounds(sprite);
		return draggedBounds ?? clampBounds(properties.bbox, sprite);
	});
	/** (While the mask is shown, clicking on frames is for changing that) */
	let moveOrigin = $derived(
		open.origin ? (open.collision ? ('drag' as const) : ('anywhere' as const)) : undefined
	);
	/** The mask that's shown, if any */
	let mask = $derived.by(() => {
		if (!properties || !bounds || !open.collision) return undefined;
		const { bboxMode, collisionKind } = properties;
		if (bboxMode === maskModes.automatic) return undefined;
		const shape = maskTypes.find((t) => t.kind === collisionKind)?.shape;
		return shape && { bounds, shape, isEditable: bboxMode === maskModes.manual };
	});

	vscode.onMessage(setSprite);
	vscode.postMessage({ kind: 'ready' });

	function setSprite({ sprite: updated, savedEdit, savedZoom }: SpriteMessage) {
		const isOther = sprite?.name !== updated.name;
		// (If they're not for the latest change, that one is yet to be saved)
		if (isOther || savedEdit === unsavedEdit) {
			unsaved = {};
			unsavedEdit = undefined;
		}
		if (isOther || savedZoom === unsavedZoom?.edit) unsavedZoom = undefined;
		// (If the frames changed, the one with the mask being dragged may be gone)
		if (isOther || sprite?.frameUrls.join() !== updated.frameUrls.join()) {
			draggedBounds = undefined;
		}
		if (isOther) hovered = undefined;
		sprite = updated;
	}

	function edit(changes: Partial<SpriteProperties>) {
		if (!sprite) return;
		unsaved = { ...unsaved, ...changes };
		unsavedEdit = nextEdit++;
		vscode.postMessage({ kind: 'edit', edit: unsavedEdit, name: sprite.name, changes });
	}

	function setZoom(zoom: number | null) {
		if (!sprite) return;
		unsavedZoom = { edit: nextEdit++, zoom };
		vscode.postMessage({ kind: 'zoom', name: sprite.name, ...unsavedZoom });
	}

	function act(kind: SpriteActionMessage['kind']) {
		if (sprite) vscode.postMessage({ kind, name: sprite.name });
	}

	function saveDraggedBounds() {
		const dragged = draggedBounds;
		draggedBounds = undefined;
		if (!dragged || !sprite || !properties) return;
		// (Don't fix masks that are past the frame by just clicking on them)
		if (!sameBounds(dragged, clampBounds(properties.bbox, sprite))) edit({ bbox: dragged });
	}

	function onwheel(event: WheelEvent) {
		if (!event.ctrlKey && !event.metaKey) return;
		event.preventDefault();
		setZoom(wheelZoom(zoom, event.deltaY));
	}

	function setOpen(section: keyof OpenSections, isOpen: boolean) {
		if (open[section] === isOpen) return;
		open[section] = isOpen;
		vscode.setState({ open: $state.snapshot(open) });
	}

	if (import.meta.env.DEV && vscode.developmentMode) {
		void import('./samples.ts').then(({ addSamplePicker }) => addSamplePicker(setSprite));
	}
</script>

{#if sprite && properties && bounds}
	<main>
		<Toolbar
			{sprite}
			{properties}
			{zoom}
			{hovered}
			canResetZoom={chosenZoom !== null}
			onedit={edit}
			onzoom={setZoom}
			onreveal={() => act('reveal')}
		/>
		<div class="panes">
			<aside>
				<Section title="Origin" bind:open={() => open.origin, (v) => setOpen('origin', v)}>
					<OriginSection {sprite} {properties} onedit={edit} />
				</Section>
				<Section
					title="Texture Settings"
					bind:open={() => open.texture, (v) => setOpen('texture', v)}
				>
					<TextureSection {sprite} {properties} onedit={edit} onaction={act} />
				</Section>
				<Section
					title="Collision Mask"
					bind:open={() => open.collision, (v) => setOpen('collision', v)}
				>
					<CollisionSection {sprite} {properties} {bounds} onedit={edit} onaction={act} />
				</Section>
			</aside>
			<!-- (There are also buttons for zooming) -->
			<div class="frames" {onwheel}>
				<div bind:clientWidth={availableWidth}>
					<Frames
						{sprite}
						{properties}
						scale={zoom / pixelRatio}
						{mask}
						{moveOrigin}
						onorigin={(position) => edit({ ...position, origin: customOrigin })}
						onmask={(dragged) => (draggedBounds = dragged)}
						onmaskrelease={saveDraggedBounds}
						onhover={(pixel) => (hovered = pixel)}
					/>
				</div>
			</div>
		</div>
	</main>
{/if}

<style>
	/* (Overrides the padding that VSCode adds) */
	:global(html body) {
		margin: 0;
		padding: 0;
	}
	main {
		--color-editor-border: var(--vscode-panel-border, var(--color-border));
		display: flex;
		flex-direction: column;
		height: 100vh;
		container-type: inline-size;
	}
	.panes {
		flex: 1;
		display: flex;
		min-height: 0;
	}
	aside {
		flex: none;
		width: 260px;
		overflow-y: auto;
		background-color: var(--vscode-sideBar-background);
		border-inline-end: 1px solid var(--color-editor-border);
	}
	.frames {
		flex: 1;
		min-width: 0;
		padding: 16px;
		overflow: auto;
		/* So that a scrollbar doesn't change the available width, and so the zoom */
		scrollbar-gutter: stable;
	}
	@container (max-width: 600px) {
		.panes {
			flex-direction: column;
			overflow-y: auto;
		}
		aside {
			width: auto;
			overflow: visible;
			border-inline-end: none;
			border-block-end: 1px solid var(--color-editor-border);
		}
		.frames {
			flex: none;
		}
	}
</style>
