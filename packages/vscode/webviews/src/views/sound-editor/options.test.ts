import type { SoundProperties } from '@local-vscode/shared';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compression, findInapplicable, selectOptions } from './options.ts';

describe('sound editor options', () => {
	const properties: SoundProperties = {
		volume: 1,
		compression: compression.uncompressed,
		conversionMode: 0,
		channelFormat: 1,
		sampleRate: 44100,
		bitDepth: 1,
		compressionQuality: 4,
		audioGroup: 'audiogroup_default',
		exportDir: ''
	};
	const inapplicable = (changes: Partial<SoundProperties>, file = 'snd.wav') =>
		Object.keys(findInapplicable({ ...properties, ...changes }, file)).sort();

	it('only offer the settings that apply to the sound', () => {
		assert.deepEqual(inapplicable({}), ['compressionQuality', 'conversionMode']);
		assert.deepEqual(inapplicable({}, 'snd.OGG'), ['compressionQuality', 'conversionMode']);
		for (const kind of [compression.compressed, compression.uncompressedOnLoad]) {
			assert.deepEqual(inapplicable({ compression: kind }), ['bitDepth', 'conversionMode']);
			assert.deepEqual(inapplicable({ compression: kind }, 'snd.ogg'), ['bitDepth']);
		}
		assert.deepEqual(inapplicable({ compression: compression.streamed }, 'snd.ogg'), [
			'audioGroup',
			'bitDepth'
		]);
	});

	it('show values that GameMaker does not offer', () => {
		const options = [{ value: 1, label: 'One' }];
		assert.deepEqual(selectOptions(options, 1), [{ value: '1', label: 'One' }]);
		assert.deepEqual(selectOptions(options, 2), [
			{ value: '2', label: '2 (unknown)', disabled: true },
			{ value: '1', label: 'One' }
		]);
	});
});
