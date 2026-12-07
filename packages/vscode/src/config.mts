import {
  defaultStitchConfig,
  readStitchConfigLayers,
  resolveStitchConfig,
  type StitchConfig,
  type StitchConfigInput,
  type StitchConfigLayer,
} from '@bscotch/stitch-config';
import type { LauncherOptions } from '@bscotch/stitch-launcher';
import vscode from 'vscode';
import { logger } from './log.mjs';

/** Release channels shown by default (v2 channel names) */
export const defaultReleaseChannels = ['lts2026', 'beta'];

/**
 * Channel names used before the v2 releases feed, and their v2 names.
 * The legacy "lts" channel covered the LTS 2022 series.
 */
const legacyChannelNames: Record<string, string[]> = {
  stable: ['monthly'],
  lts: ['lts2022', 'lts2026'],
};

/** Convert legacy channel names to v2 names, removing duplicates */
export function migrateChannelNames(channels: string[]): string[] {
  return [...new Set(channels.flatMap((c) => legacyChannelNames[c] ?? [c]))];
}

export function hasLegacyChannelNames(channels: string[]): boolean {
  return channels.some((c) => c in legacyChannelNames);
}

/**
 * The VSCode settings (without their `stitch.` prefix) that set values of
 * the Stitch config (see `@bscotch/stitch-config`), with the path of the
 * config value each one sets. When one of these is set in VSCode, it takes
 * precedence over the Stitch config files.
 */
const configSettings: [setting: string, configPath: string[]][] = [
  ...Object.keys(defaultStitchConfig.diagnostics).map(
    (key): [string, string[]] => [
      key === 'autoDeclaredGlobalsPrefixes'
        ? 'diagnostics.autoDeclaredGlobalsPatterns'
        : `diagnostics.${key}`,
      ['diagnostics', key],
    ],
  ),
  ['gml.format.preset', ['format', 'preset']],
  ['editing.autocomplete.ignoredPrefix', ['completion', 'ignoredPrefix']],
  ...Object.keys(defaultStitchConfig.completion.ranking).map(
    (key): [string, string[]] => [
      `editing.autocomplete.ranking.${key}`,
      ['completion', 'ranking', key],
    ],
  ),
  ...Object.keys(defaultStitchConfig.workspaceSymbols).map(
    (key): [string, string[]] => [
      `editing.workspaceSymbols.${key}`,
      ['workspaceSymbols', key],
    ],
  ),
  ['editing.reprocessOnTypeDelay', ['analysisDelay']],
  ['run.defaultCompiler', ['run', 'compiler']],
  ['run.defaultConfig', ['run', 'config']],
  ['gameMaker.launcher.ideCacheDir', ['launcher', 'ideCacheDir']],
  ['gameMaker.launcher.downloadsDir', ['launcher', 'downloadsDir']],
  ['gameMaker.launcher.sevenZipPath', ['launcher', 'sevenZipPath']],
  ['gameMaker.gmlSpecPaths', ['gameMaker', 'gmlSpecPaths']],
  [
    'gameMaker.disableGameMakerUpdatePrompt',
    ['gameMaker', 'suppressUpdatePrompt'],
  ],
  ['projects.includePrefabs', ['projects', 'includePrefabs']],
  ['groups.autoAssign', ['groups', 'autoAssign']],
  ['sprites.cleanOnSpineSpriteChange', ['sprites', 'cleanOnSpineSpriteChange']],
];

class VscodeSettings {
  public context!: vscode.ExtensionContext;
  /** The user's Stitch config file, as last read */
  protected userConfigLayers: StitchConfigLayer[] = [];

  get config() {
    return vscode.workspace.getConfiguration('stitch');
  }

  /**
   * The Stitch config values set in VSCode's user or workspace settings.
   * (Settings left at their defaults aren't included, so that the Stitch
   * config files apply.)
   */
  get configOverrides(): StitchConfigInput {
    const overrides: Record<string, any> = {};
    for (const [setting, configPath] of configSettings) {
      const found = this.config.inspect<unknown>(setting);
      const value =
        found?.workspaceFolderValue ??
        found?.workspaceValue ??
        found?.globalValue;
      // (Empty strings are how unset paths show up in the settings editor)
      if (value === undefined || value === '') continue;
      let target = overrides;
      for (const key of configPath.slice(0, -1)) target = target[key] ??= {};
      target[configPath.at(-1)!] = value;
    }
    return overrides;
  }

  /**
   * The Stitch config that applies outside of any project: the user's config
   * file, with VSCode's settings taking precedence. (For a project's config,
   * use the project's `config`.)
   */
  get stitch(): StitchConfig {
    return resolveStitchConfig([
      ...this.userConfigLayers,
      { source: 'VSCode settings', value: this.configOverrides },
    ]).config;
  }

  /** Read the user's Stitch config file: at startup, and when it changes */
  async reloadStitchConfig(): Promise<void> {
    const { layers, issues } = await readStitchConfigLayers();
    this.userConfigLayers = layers;
    issues.push(...resolveStitchConfig(layers).issues);
    for (const issue of issues) {
      logger.warn(`Invalid Stitch config (${issue.source}): ${issue.message}`);
    }
  }

  get allowedProjects() {
    return this.config.get<string[]>('assets.filters.allowedProjects') || [];
  }

  get killOthersOnRun() {
    return this.config.get<boolean>('run.killOthers') ?? true;
  }

  get sortSpriteSourceChangesBy() {
    return (
      this.config.get<'recency' | 'name'>('sprites.sources.sortChangesBy') ??
      'recency'
    );
  }
  get releaseNotesChannels(): string[] {
    // Settings are migrated on activation, but convert here too in case
    // a legacy value comes from somewhere that couldn't be migrated.
    return migrateChannelNames(
      this.config.get<string[]>('gameMaker.releases.notes.channels') ||
        defaultReleaseChannels,
    );
  }
  /**
   * Options for `@bscotch/stitch-launcher`, outside of any project. (For a
   * project, use its `launcherOptions`.)
   */
  get launcherOptions(): LauncherOptions {
    return launcherOptionsFor(this.stitch);
  }

  get enableFunctionSignatureStatus() {
    return this.config.get<boolean>('editing.signatureStatus.enable');
  }
  get functionSignatureStatusAlignment(): vscode.StatusBarAlignment {
    const alignment = this.config.get<'left' | 'right'>(
      'editing.signatureStatus.alignment',
    );
    if (alignment === 'left') {
      return vscode.StatusBarAlignment.Left;
    }
    return vscode.StatusBarAlignment.Right;
  }
  get enableYyFormatting() {
    return this.config.get<boolean>('yy.format.enable');
  }
  get runInTerminal(): boolean {
    return this.config.get<boolean>('run.inTerminal') ?? true;
  }
  get runnerViewFontFamily(): string | null {
    return this.config.get<string>('runView.fontFamily') ?? '';
  }
  get runnerViewFontSize(): number {
    return this.config.get<number>('runView.fontSize') ?? 0;
  }
  get runnerViewMaxLogs(): number {
    const maxLogs = this.config.get<number>('runView.maxLogs') ?? 10_000;
    return Math.max(100, Math.floor(maxLogs) || 0);
  }
  /** 0 for no minimum */
  get minInitialSpriteWidth(): number {
    return this.config.get<number>('sprites.editor.minInitialWidth') ?? 128;
  }
  /** 0 for no maximum */
  get maxInitialSpriteWidth(): number {
    return this.config.get<number>('sprites.editor.maxInitialWidth') ?? 512;
  }
  get spriteZoomScope(): 'sprite' | 'shared' {
    const scope = this.config.get<string>('sprites.editor.zoomScope');
    return scope === 'shared' ? 'shared' : 'sprite';
  }
  get spriteAutoImportDelay(): number {
    return (
      this.config.get<number>('sprites.sources.watcherDebounceInterval') ?? 1000
    );
  }
  get spriteAutoImportOnStartup() {
    return this.config.get<boolean>('sprites.sources.watchOnStartup') ?? false;
  }
  get enableGmlFormatting(): boolean {
    return this.config.get<boolean>('gml.format.enable') ?? true;
  }
  get openFoldersOnFilter() {
    return this.config.get<boolean>('assets.filters.openAllFolders') ?? false;
  }
}

/** Options for `@bscotch/stitch-launcher`, from a Stitch config */
export function launcherOptionsFor(config: StitchConfig): LauncherOptions {
  return { ...config.launcher, logger: logger.withPrefix('LAUNCHER') };
}

export const stitchConfig = new VscodeSettings();
