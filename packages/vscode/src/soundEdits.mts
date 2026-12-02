/**
 * Reading and changing the properties of sounds that can be edited in the
 * sound editor. (Separate from the editor so that it doesn't need VSCode.)
 */
import {
  SoundBitDepth,
  SoundChannel,
  SoundCompression,
  type YySound,
} from '@bscotch/yy';
import type { SoundProperties } from '@local-vscode/shared';

/** The sample rates that GameMaker offers */
export const soundSampleRates = [5512, 11025, 22050, 32000, 44100, 48000];

/** The values of `conversionMode` (GameMaker's names) */
export const SoundConversionMode = {
  Automatic: 0,
  Required: 1,
} as const;

/**
 * The fields of the newer yy format (GameMaker 2024.1400 and later), which
 * older ones don't have
 */
const v2Fields = ['compressionQuality', 'exportDir'] as const;

/** Whether the sound's yy data is in the newer format */
function isV2(yy: YySound): boolean {
  return '$GMSound' in yy && yy.$GMSound === 'v2';
}

/** The properties that the sound's yy format doesn't have */
export function listUnsupportedSoundProperties(
  yy: YySound,
): (keyof SoundProperties)[] {
  return isV2(yy) ? [] : [...v2Fields];
}

export function readSoundProperties(yy: YySound): SoundProperties {
  const v2 = isV2(yy) ? (yy as Extract<YySound, { $GMSound: 'v2' }>) : null;
  return {
    volume: yy.volume,
    compression: yy.compression,
    conversionMode: yy.conversionMode ?? SoundConversionMode.Automatic,
    channelFormat: v2 ? v2.channelFormat : (yy as { type: number }).type,
    sampleRate: yy.sampleRate,
    bitDepth: yy.bitDepth,
    compressionQuality: v2?.compressionQuality ?? 4,
    audioGroup: yy.audioGroupId?.name ?? '',
    exportDir: v2?.exportDir ?? '',
  };
}

/** The changes that would actually change the sound */
export function findActualSoundChanges(
  yy: YySound,
  changes: Partial<SoundProperties>,
): Partial<SoundProperties> {
  const current: Record<string, unknown> = { ...readSoundProperties(yy) };
  return Object.fromEntries(
    Object.entries(changes).filter(
      ([field, value]) => value !== current[field],
    ),
  );
}

export interface SoundChangeContext {
  /** The names of the project's audio groups */
  audioGroups: string[];
  /** Whether the Stitch config assigns the sound's audio group */
  isAssigned: boolean;
}

/**
 * Change a sound's yy data. Only the fields that have to do with the given
 * properties are changed.
 *
 * @throws (before changing anything) if any of the changes are invalid
 */
export function applySoundChanges(
  yy: YySound,
  changes: Partial<SoundProperties>,
  { audioGroups, isAssigned }: SoundChangeContext,
): void {
  const unsupported = listUnsupportedSoundProperties(yy);
  for (const [field, value] of Object.entries(changes)) {
    const validate = validators[field as keyof SoundProperties];
    check(
      Object.hasOwn(validators, field) && validate(value),
      `Invalid value for ${field}: ${JSON.stringify(value)}`,
    );
    check(
      !unsupported.includes(field as keyof SoundProperties),
      `Its ${field} can't be set until the project is upgraded to GameMaker 2024.1400 or later.`,
    );
  }
  const { audioGroup } = changes;
  if (audioGroup !== undefined) {
    check(
      !isAssigned,
      'Its audio group is assigned by the Stitch config, so it must be changed there.',
    );
    check(
      audioGroups.includes(audioGroup),
      `The project has no audio group named "${audioGroup}".`,
    );
  }

  // (The types of the values have been checked)
  const data = yy as unknown as Record<string, unknown>;
  for (const field of [
    'volume',
    'compression',
    'conversionMode',
    'sampleRate',
    'bitDepth',
    ...v2Fields,
  ] as const) {
    if (changes[field] !== undefined) data[field] = changes[field];
  }
  if (changes.channelFormat !== undefined) {
    data[isV2(yy) ? 'channelFormat' : 'type'] = changes.channelFormat;
  }
  if (audioGroup !== undefined) {
    yy.audioGroupId = { name: audioGroup, path: `audiogroups/${audioGroup}` };
  }
}

const isOneOf = (values: Iterable<unknown>) => (value: unknown) =>
  [...values].includes(value);

/** Checks for values that come from a webview */
const validators: Record<keyof SoundProperties, (value: unknown) => boolean> = {
  volume: (value) =>
    Number.isFinite(value) && (value as number) >= 0 && (value as number) <= 1,
  compression: isOneOf(Object.values(SoundCompression)),
  conversionMode: isOneOf(Object.values(SoundConversionMode)),
  channelFormat: isOneOf(Object.values(SoundChannel)),
  sampleRate: isOneOf(soundSampleRates),
  bitDepth: isOneOf(Object.values(SoundBitDepth)),
  compressionQuality: (value) =>
    Number.isInteger(value) &&
    (value as number) >= 0 &&
    (value as number) <= 10,
  audioGroup: (value) => typeof value === 'string' && !!value,
  // (GameMaker lets it be anything)
  exportDir: (value) => typeof value === 'string',
};

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
