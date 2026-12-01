import type { SpriteBounds } from '@local-vscode/shared';

/** The values of a sprite's `bboxMode` */
export const maskModes = { automatic: 0, fullImage: 1, manual: 2 } as const;

export interface MaskType {
	/** The value of a sprite's `collisionKind` */
	kind: number;
	label: string;
	/** Types without a shape can only be edited in GameMaker */
	shape?: 'rectangle' | 'ellipse' | 'diamond';
}

export const maskTypes: MaskType[] = [
	{ kind: 1, label: 'Rectangle', shape: 'rectangle' },
	{ kind: 5, label: 'Rectangle with Rotation', shape: 'rectangle' },
	{ kind: 2, label: 'Ellipse', shape: 'ellipse' },
	{ kind: 3, label: 'Diamond', shape: 'diamond' },
	{ kind: 0, label: 'Precise' },
	{ kind: 4, label: 'Precise Per Frame' },
	{ kind: 6, label: 'Spine Collision Mesh' }
];

export const corners = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type Corner = (typeof corners)[number];

interface Size {
	width: number;
	height: number;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}

export function fullBounds({ width, height }: Size): SpriteBounds {
	return { left: 0, top: 0, right: width - 1, bottom: height - 1 };
}

export function sameBounds(a: SpriteBounds, b: SpriteBounds): boolean {
	return a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;
}

/** Whole pixels, within the frame, and covering at least one pixel */
export function clampBounds(bounds: SpriteBounds, { width, height }: Size): SpriteBounds {
	const left = clamp(Math.round(bounds.left), 0, width - 1);
	const top = clamp(Math.round(bounds.top), 0, height - 1);
	return {
		left,
		top,
		right: clamp(Math.round(bounds.right), left, width - 1),
		bottom: clamp(Math.round(bounds.bottom), top, height - 1)
	};
}

/** Move by a distance (in sprite pixels), as far as the frame allows */
export function moveBounds(
	bounds: SpriteBounds,
	distance: { x: number; y: number },
	{ width, height }: Size
): SpriteBounds {
	const x = clamp(Math.round(distance.x), -bounds.left, width - 1 - bounds.right);
	const y = clamp(Math.round(distance.y), -bounds.top, height - 1 - bounds.bottom);
	return {
		left: bounds.left + x,
		top: bounds.top + y,
		right: bounds.right + x,
		bottom: bounds.bottom + y
	};
}

/** Move a corner by a distance (in sprite pixels), as far as the frame and opposite corner allow */
export function resizeBounds(
	bounds: SpriteBounds,
	corner: Corner,
	distance: { x: number; y: number },
	{ width, height }: Size
): SpriteBounds {
	const x = Math.round(distance.x);
	const y = Math.round(distance.y);
	const { left, top, right, bottom } = bounds;
	const [vertical, horizontal] = corner.split('-');
	return {
		left: horizontal === 'left' ? clamp(left + x, 0, right) : left,
		top: vertical === 'top' ? clamp(top + y, 0, bottom) : top,
		right: horizontal === 'right' ? clamp(right + x, left, width - 1) : right,
		bottom: vertical === 'bottom' ? clamp(bottom + y, top, height - 1) : bottom
	};
}
