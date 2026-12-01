export interface Origin {
	xorigin: number;
	yorigin: number;
}

interface Size {
	width: number;
	height: number;
}

/** Make a value a valid origin, for a sprite's width or height */
export function clampOrigin(value: number, size: number): number {
	return Math.min(Math.max(Math.floor(value), 0), size - 1);
}

/**
 * Get the origin for a position on the displayed image, which
 * can be any size (independently of the sprite's size, and zoom).
 */
export function originFromPoint(
	point: { x: number; y: number },
	image: Size & { left: number; top: number },
	sprite: Size
): Origin {
	return {
		xorigin: clampOrigin(((point.x - image.left) / image.width) * sprite.width, sprite.width),
		yorigin: clampOrigin(((point.y - image.top) / image.height) * sprite.height, sprite.height)
	};
}

/** The value of a sprite's `origin` when it's not one of the presets */
export const customOrigin = 9;

export interface OriginPreset extends Origin {
	name: string;
	/** The value of a sprite's `origin` */
	origin: number;
}

/** The same presets (and positions) as GameMaker's */
export function originPresets({ width, height }: Size): OriginPreset[] {
	const xs = { Left: 0, Center: Math.floor(width / 2), Right: width };
	const ys = { Top: 0, Middle: Math.floor(height / 2), Bottom: height };
	return Object.entries(ys).flatMap(([vertical, yorigin], row) =>
		Object.entries(xs).map(([horizontal, xorigin], column) => ({
			name: `${vertical} ${horizontal}`,
			origin: row * 3 + column,
			xorigin,
			yorigin
		}))
	);
}

/** The preset that a sprite is using, if its origin is still there */
export function findOriginPreset(
	sprite: Origin & { origin: number },
	presets: OriginPreset[]
): OriginPreset | undefined {
	return presets.find(
		(p) =>
			p.origin === sprite.origin && p.xorigin === sprite.xorigin && p.yorigin === sprite.yorigin
	);
}
