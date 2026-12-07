/**
 * Loading the Stitch config, by combining these sources (later ones take
 * precedence):
 *
 * 1. The defaults in the schema
 * 2. The user config: `~/.stitch/config.json`
 * 3. The project config: `stitch.config.json`, next to the `.yyp` file
 * 4. The local project config: `stitch.config.local.json`, next to the `.yyp`
 * 5. Overrides from the tool being used (CLI flags, editor settings, etc.)
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import {
  type StitchConfig,
  stitchConfigFilename,
  type StitchConfigInput,
  stitchConfigSchema,
  stitchLocalConfigFilename,
  stitchUserConfigFilename,
} from './schema.ts';

export interface StitchConfigLocations {
  /** The folder containing the project's `.yyp` file */
  projectDir?: string;
  /** Defaults to `$STITCH_CONFIG_DIR`, else `~/.stitch` */
  userConfigDir?: string;
}

export interface StitchConfigLayer {
  /** Where the values came from (e.g. a file path), for reporting issues */
  source: string;
  /** Unvalidated config values, e.g. the parsed content of a config file */
  value: unknown;
}

export interface StitchConfigIssue {
  source: string;
  message: string;
}

export interface ResolvedStitchConfig {
  config: StitchConfig;
  /** Problems with the layers. A layer with a problem is left out entirely. */
  issues: StitchConfigIssue[];
}

/** The paths of the config files, whether or not they exist */
export function stitchConfigPaths(locations: StitchConfigLocations = {}): {
  user: string;
  project?: string;
  local?: string;
} {
  const userDir =
    locations.userConfigDir ??
    process.env.STITCH_CONFIG_DIR ??
    path.join(os.homedir(), '.stitch');
  const { projectDir } = locations;
  return {
    user: path.join(userDir, stitchUserConfigFilename),
    project: projectDir && path.join(projectDir, stitchConfigFilename),
    local: projectDir && path.join(projectDir, stitchLocalConfigFilename),
  };
}

/**
 * Combine configs, with later ones taking precedence. Objects are merged,
 * while anything else (including arrays) replaces what was set before.
 */
export function mergeStitchConfigs(
  ...configs: StitchConfigInput[]
): StitchConfigInput {
  const merged: Record<string, unknown> = {};
  for (const config of configs) mergeInto(merged, config);
  return merged;
}

/**
 * Combine config layers (lowest precedence first) and apply the defaults.
 * Layers that don't match the schema are reported and left out.
 */
export function resolveStitchConfig(
  layers: StitchConfigLayer[],
): ResolvedStitchConfig {
  const issues: StitchConfigIssue[] = [];
  const valid: StitchConfigInput[] = [];
  for (const { source, value } of layers) {
    const result = stitchConfigSchema.safeParse(value);
    if (result.success) {
      valid.push(value as StitchConfigInput);
    } else {
      issues.push({ source, message: z.prettifyError(result.error) });
    }
  }
  return {
    config: stitchConfigSchema.parse(mergeStitchConfigs(...valid)),
    issues,
  };
}

/**
 * Read the config files that exist, lowest precedence first, without
 * validating their content. Keep the layers to combine them again later
 * (with `resolveStitchConfig()`) without re-reading the files, e.g. when only
 * the overrides change.
 */
export async function readStitchConfigLayers(
  locations: StitchConfigLocations = {},
): Promise<{ layers: StitchConfigLayer[]; issues: StitchConfigIssue[] }> {
  const paths = stitchConfigPaths(locations);
  const issues: StitchConfigIssue[] = [];
  const layers: StitchConfigLayer[] = [];
  for (const file of [paths.user, paths.project, paths.local]) {
    if (!file) continue;
    try {
      const text = await fsp.readFile(file, 'utf8');
      layers.push({ source: file, value: JSON.parse(text) });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue;
      issues.push({ source: file, message: (err as Error).message });
    }
  }
  return { layers, issues };
}

/** Read the config files and combine them with any overrides */
export async function loadStitchConfig(
  options: StitchConfigLocations & { overrides?: StitchConfigInput } = {},
): Promise<ResolvedStitchConfig> {
  const { layers, issues } = await readStitchConfigLayers(options);
  if (options.overrides) {
    layers.push({ source: 'overrides', value: options.overrides });
  }
  const resolved = resolveStitchConfig(layers);
  return { config: resolved.config, issues: [...issues, ...resolved.issues] };
}

function mergeInto(
  target: Record<string, unknown>,
  source: Record<string, unknown>,
): void {
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    const existing = target[key];
    if (isPlainObject(value)) {
      const into = isPlainObject(existing) ? existing : {};
      target[key] = into;
      mergeInto(into, value);
    } else {
      target[key] = value;
    }
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
