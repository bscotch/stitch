const minZoom = 0.05;
const maxZoom = 64;
/** What the zoom buttons go through */
const steps = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32];

export function clampZoom(zoom: number): number {
	return Math.min(Math.max(zoom, minZoom), maxZoom);
}

/**
 * The zoom to use, given what the user chose (if anything).
 *
 * Zooms are in screen pixels per sprite pixel, so that sprites are shown at
 * their actual size at a zoom of 1, however the screen and VSCode are scaled.
 * Widths are in CSS pixels, which do get scaled.
 */
export function effectiveZoom({
	zoom,
	spriteWidth,
	initialWidths,
	availableWidth,
	pixelRatio
}: {
	zoom: number | null;
	spriteWidth: number;
	/** 0 for no limit. If they conflict, the minimum is used. */
	initialWidths: { min: number; max: number };
	/** 0 if it isn't known yet */
	availableWidth: number;
	/** Screen pixels per CSS pixel */
	pixelRatio: number;
}): number {
	if (zoom !== null) return zoom;
	const zoomForWidth = (width: number) => (width * pixelRatio) / spriteWidth;
	let initial = 1;
	if (initialWidths.max > 0) initial = Math.min(initial, zoomForWidth(initialWidths.max));
	initial = Math.max(initial, zoomForWidth(initialWidths.min));
	if (availableWidth > 0) initial = Math.min(initial, zoomForWidth(availableWidth));
	return clampZoom(initial);
}

export function stepZoom(zoom: number, direction: 'in' | 'out'): number {
	// (Zooms that are displayed the same are the same)
	const margin = 0.005;
	if (direction === 'in') {
		return steps.find((s) => s > zoom + margin) ?? clampZoom(zoom * 1.5);
	}
	return steps.findLast((s) => s < zoom - margin) ?? clampZoom(zoom / 1.5);
}

export function wheelZoom(zoom: number, deltaY: number): number {
	return clampZoom(zoom * Math.exp(-deltaY * 0.002));
}
