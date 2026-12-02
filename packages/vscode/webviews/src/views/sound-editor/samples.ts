import type { SoundInfo, SoundMessage, SoundProperties } from '@local-vscode/shared';

/** A few seconds of a fading, wobbling tone, as a WAV file */
function createSampleWav(): Blob {
	const rate = 22050;
	const seconds = 4;
	const samples = rate * seconds;
	const view = new DataView(new ArrayBuffer(44 + samples * 2));
	const text = (offset: number, value: string) =>
		[...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
	text(0, 'RIFF');
	view.setUint32(4, 36 + samples * 2, true);
	text(8, 'WAVEfmt ');
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true); // PCM
	view.setUint16(22, 1, true); // Mono
	view.setUint32(24, rate, true);
	view.setUint32(28, rate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	text(36, 'data');
	view.setUint32(40, samples * 2, true);
	for (let i = 0; i < samples; i++) {
		const t = i / rate;
		const envelope = Math.abs(Math.sin(Math.PI * t * 1.5)) * (1 - t / seconds);
		const value = Math.sin(2 * Math.PI * 330 * t) * envelope * 0.8;
		view.setInt16(44 + i * 2, value * 0x7fff, true);
	}
	return new Blob([view.buffer], { type: 'audio/wav' });
}

const wav = createSampleWav();
const file = { name: 'mus_brubus_loop.wav', url: URL.createObjectURL(wav), size: wav.size };

const properties: SoundProperties = {
	volume: 0.8,
	compression: 3,
	conversionMode: 0,
	channelFormat: 1,
	sampleRate: 44100,
	bitDepth: 1,
	compressionQuality: 4,
	audioGroup: 'audiogroup_default',
	exportDir: ''
};
const sound: SoundInfo = {
	name: 'mus_brubus_loop',
	file,
	properties,
	unsupported: [],
	audioGroups: ['audiogroup_default', 'music', 'sfx']
};
const assignment = { folder: 'Sounds/Music', group: 'music' };

const samples: Record<
	string,
	Partial<SoundProperties> & { assigned?: boolean; old?: boolean; noFile?: boolean }
> = {
	streamed: {},
	uncompressed: { compression: 0, audioGroup: 'sfx' },
	'ogg file': { compression: 1 },
	assigned: { compression: 1, audioGroup: 'music', assigned: true },
	misassigned: { compression: 1, assigned: true },
	'missing group': { compression: 1, audioGroup: 'Nope' },
	'older GameMaker': { compression: 1, old: true },
	'no file': { noFile: true }
};

/** Dev server only: a menu for switching between samples */
export function addSamplePicker(setSound: (message: SoundMessage) => void) {
	const show = (name: string) => {
		const { assigned, old, noFile, ...changes } = samples[name];
		setSound({
			kind: 'sound',
			sound: {
				...sound,
				name: `${sound.name} (${name})`,
				file: noFile
					? undefined
					: name === 'ogg file'
						? { ...file, name: 'mus_brubus_loop.ogg' }
						: file,
				properties: { ...properties, ...changes },
				unsupported: old ? ['compressionQuality', 'exportDir'] : [],
				assignment: assigned ? assignment : undefined
			}
		});
	};
	const select = document.createElement('select');
	select.id = 'dev-sample';
	select.title = 'Sample (dev server only)';
	select.style.cssText = 'position: fixed; bottom: 0; right: 0';
	for (const name of Object.keys(samples)) select.add(new Option(name));
	select.addEventListener('change', () => show(select.value));
	document.body.append(select);
	show(select.value);
}
