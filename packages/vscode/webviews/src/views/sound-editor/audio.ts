/** The lowest and highest sample in each part of a sound, from -1 to 1 */
export interface Peaks {
	min: number[];
	max: number[];
}

/**
 * Split a sound into `count` equal parts (or fewer, if it doesn't have that
 * many samples) and find the lowest and highest sample of each, across all
 * channels.
 */
export function computePeaks(channels: ArrayLike<number>[], count: number): Peaks {
	const length = Math.max(0, ...channels.map((c) => c.length));
	count = Math.max(0, Math.min(Math.floor(count), length));
	const peaks: Peaks = { min: new Array(count).fill(0), max: new Array(count).fill(0) };
	for (let i = 0; i < count; i++) {
		const start = Math.floor((i * length) / count);
		const end = Math.floor(((i + 1) * length) / count);
		let min = 0;
		let max = 0;
		for (const channel of channels) {
			for (let s = start; s < end && s < channel.length; s++) {
				const sample = channel[s];
				if (sample < min) min = sample;
				else if (sample > max) max = sample;
			}
		}
		peaks.min[i] = Math.max(min, -1);
		peaks.max[i] = Math.min(max, 1);
	}
	return peaks;
}

/**
 * An SVG path of the peaks, for a `viewBox` of `0 -1 {count} 2`: one bar per
 * part, from its lowest to highest sample (with a minimum height, so that
 * silence still shows up as a line).
 */
export function peaksPath({ min, max }: Peaks, minHeight = 0.02): string {
	return min
		.map((low, i) => {
			let high = max[i];
			if (high - low < minHeight) {
				const middle = (high + low) / 2;
				low = middle - minHeight / 2;
				high = middle + minHeight / 2;
			}
			const round = (n: number) => Math.round(n * 1000) / 1000;
			return `M${i} ${round(-high)}h1V${round(-low)}h-1z`;
		})
		.join('');
}

/** A duration or time, like `1:05.25` (or `5.25` when under a minute) */
export function formatTime(seconds: number): string {
	if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
	const hundredths = Math.floor(seconds * 100);
	const minutes = Math.floor(hundredths / 6000);
	const rest = ((hundredths % 6000) / 100).toFixed(2);
	return minutes ? `${minutes}:${rest.padStart(5, '0')}` : rest;
}

/** A file size, like `2.04 MB` */
export function formatSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1024 ** 2).toFixed(2)} MB`;
}
