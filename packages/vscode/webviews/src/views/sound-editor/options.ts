import type { SoundProperties } from '@local-vscode/shared';

/** The values of `compression` (a `SoundCompression`) */
export const compression = {
	uncompressed: 0,
	compressed: 1,
	uncompressedOnLoad: 2,
	streamed: 3
} as const;

export const compressionOptions = [
	{
		value: compression.uncompressed,
		label: 'Uncompressed',
		hint: 'Converted to WAV. Plays without needing to be decoded, so it’s best for sound effects.'
	},
	{
		value: compression.compressed,
		label: 'Compressed',
		hint: 'Converted to OGG. Smaller, but decoding it takes a little CPU time.'
	},
	{
		value: compression.uncompressedOnLoad,
		label: 'Decompress on Load',
		hint: 'Stored as OGG, and decompressed into memory when loaded. Plays faster, but uses more memory.'
	},
	{
		value: compression.streamed,
		label: 'Streamed',
		hint: 'Compressed, stored as OGG, and streamed from disk as it plays. Best for music.'
	}
];

export const conversionOptions = [
	{
		value: 0,
		label: 'Automatic',
		hint: 'The OGG file is used as it is, even if it doesn’t match these settings.'
	},
	{
		value: 1,
		label: 'Required',
		hint: 'The OGG file is always converted to match these settings.'
	}
];

export const channelOptions = [
	{ value: 0, label: 'Mono' },
	{ value: 1, label: 'Stereo' },
	// (GameMaker exports it as mono)
	{ value: 2, label: '3D (Mono)' }
];

export const sampleRateOptions = [5512, 11025, 22050, 32000, 44100, 48000].map((rate) => ({
	value: rate,
	label: `${rate} Hz`
}));

export const bitDepthOptions = [
	{ value: 0, label: '8 bit' },
	{ value: 1, label: '16 bit' }
];

export const qualityOptions = Array.from({ length: 11 }, (_, quality) => ({
	value: quality,
	label: `${quality}${quality === 0 ? ' (smallest)' : quality === 10 ? ' (best)' : ''}`
}));

/** Options for a `SelectField`, which uses strings */
export function selectOptions(
	options: { value: number; label: string }[],
	current: number
): { value: string; label: string; disabled?: boolean }[] {
	const listed: { value: string; label: string; disabled?: boolean }[] = options.map(
		({ value, label }) => ({ value: `${value}`, label })
	);
	// (In case it has a value that GameMaker doesn't offer)
	if (!options.some((o) => o.value === current)) {
		listed.unshift({ value: `${current}`, label: `${current} (unknown)`, disabled: true });
	}
	return listed;
}

/** Why each of the settings doesn't apply to the sound, if it doesn't */
export function findInapplicable(
	properties: SoundProperties,
	fileName: string | undefined
): Partial<Record<keyof SoundProperties, string>> {
	const isOgg = !!fileName?.toLowerCase().endsWith('.ogg');
	const isUncompressed = properties.compression === compression.uncompressed;
	const reasons: Partial<Record<keyof SoundProperties, string>> = {};
	if (!isOgg) {
		reasons.conversionMode =
			'Only applies to OGG files, which can be used without being converted.';
	} else if (isUncompressed) {
		reasons.conversionMode = 'Uncompressed sounds are always converted.';
	}
	if (isUncompressed) {
		reasons.compressionQuality = 'Only applies to compressed sounds.';
	} else {
		reasons.bitDepth = 'Only applies to uncompressed sounds.';
	}
	if (properties.compression === compression.streamed) {
		reasons.audioGroup =
			'Streamed sounds can’t be in audio groups, so GameMaker treats this one as being in the default group.';
	}
	return reasons;
}
