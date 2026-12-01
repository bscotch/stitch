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

export function originPresets({ width, height }: Size): (Origin & { name: string })[] {
	const xs = { Left: 0, Center: Math.floor(width / 2), Right: width - 1 };
	const ys = { Top: 0, Middle: Math.floor(height / 2), Bottom: height - 1 };
	return Object.entries(ys).flatMap(([vertical, yorigin]) =>
		Object.entries(xs).map(([horizontal, xorigin]) => ({
			name: vertical + horizontal,
			xorigin,
			yorigin
		}))
	);
}
