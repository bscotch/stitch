import type { GameConsoleStyle } from '@bscotch/stitch-config';

export interface IgorWebviewLog {
  /** Consecutive within a run */
  id: number;
  kind: 'stdout' | 'stderr';
  message: string;
  /** How many times in a row this was logged */
  count: number;
}
/** Which of a run's logs are still kept (the older ones get discarded) */
export interface IgorLogRetention {
  /** The ID of the oldest log that's still kept */
  firstId: number;
  /** The number of messages that were discarded */
  discarded: number;
}

export interface IgorWebviewConfig extends GameConsoleStyle {
  fontFamily: string | null;
  fontSize: number;
}

export interface IgorWebviewExtensionPostRun {
  kind: 'run';
  runtimeVersion: string;
  cmd: string;
  args: string[];
  projectName: string;
  /** Absolute path to this project's folder on disk */
  projectDir: string;
  cleaning?: boolean;
  config?: IgorWebviewConfig;
}
export interface IgorWebviewExtensionPostConfig {
  kind: 'config';
  config: IgorWebviewConfig;
}
export interface IgorWebviewExtensionPostLogs extends IgorLogRetention {
  kind: 'log';
  /** To be acknowledged with a `logs-rendered` message */
  batch: number;
  /** The first can be an updated version of the last one from the prior batch */
  logs: IgorWebviewLog[];
}
/** The view just loaded and is listening for messages, so it needs everything it should show */
export interface WebviewReadyMessage {
  kind: 'ready';
}
/** Open whatever a log refers to */
export interface WebviewOpenMessage {
  kind: 'open';
  /** The name of an asset or global symbol, or of compiled code (from a stack frame) */
  name: string;
  /** For stack frames */
  line?: number;
}
/** The view has shown a batch of logs, so it's ready for the next one */
export interface IgorLogsRenderedMessage {
  kind: 'logs-rendered';
  batch: number;
}
/** Everything about the latest run, replacing whatever the view has */
export interface IgorSnapshotMessage extends IgorLogRetention {
  kind: 'snapshot';
  /** To be acknowledged with a `logs-rendered` message */
  batch: number;
  run: IgorWebviewExtensionPostRun;
  logs: IgorWebviewLog[];
  exitCode: number | null;
}
export interface IgorExitedMessage {
  kind: 'exited';
  code: number | null;
}
export interface ToggleSearchMessage {
  kind: 'toggle-search';
}
export interface IgorLineWrapMessage {
  kind: 'line-wrap';
  wrap: boolean;
}

/** The names of the project's assets and global symbols, which logs can link to */
export interface IgorLinkNamesMessage {
  kind: 'link-names';
  names: string[];
}
export type IgorWebviewExtensionPosts =
  | IgorSnapshotMessage
  | IgorExitedMessage
  | IgorWebviewExtensionPostConfig
  | IgorWebviewExtensionPostRun
  | IgorWebviewExtensionPostLogs
  | IgorLineWrapMessage
  | IgorLinkNamesMessage
  | ToggleSearchMessage;
export type IgorWebviewPosts =
  WebviewReadyMessage | WebviewOpenMessage | IgorLogsRenderedMessage;

export interface ReleaseInfo {
  version: string;
  runtimeVersion: string;
  /** As parseable by `Date` */
  publishedAt: string;
  /** Most stable first */
  channels: string[];
  /** Names of the open projects that use this release */
  usedBy: string[];
  /** Whether any open projects *don't* use this release */
  canUse: boolean;
}
export interface ReleasesMessage {
  kind: 'releases';
  /** The channels that are shown */
  channels: string[];
  releases: ReleaseInfo[];
}
export interface SetVersionMessage {
  kind: 'set-version';
  version: string;
}
export interface OpenChannelsSettingMessage {
  kind: 'open-channels-setting';
}

/** Things that all asset editors (for sprites and sounds) can do */
export type AssetEditorAction =
  | 'reveal'
  /** Open the Stitch config's assignment of the asset's group */
  | 'open-assignment'
  /** Put the asset in the group assigned by the Stitch config */
  | 'fix-group'
  /** Have the user name a new group to put the asset in */
  | 'new-group';

/** Inclusive, in pixels */
export interface SpriteBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
/** The properties of a sprite that can be edited, named as in its yy file */
export interface SpriteProperties {
  /** A `SpriteOrigin` (edits of the position should include this) */
  origin: number;
  xorigin: number;
  yorigin: number;
  playbackSpeed: number;
  /** A `SpritePlaybackSpeedType` */
  playbackSpeedType: number;
  HTile: boolean;
  VTile: boolean;
  /** Whether it has a separate texture page */
  For3D: boolean;
  preMultiplyAlpha: boolean;
  edgeFiltering: boolean;
  /** The name of its texture group */
  textureGroup: string;
  /** A `SpriteBoundingBoxMode` */
  bboxMode: number;
  /** A `SpriteCollisionKind` */
  collisionKind: number;
  /** The collision mask's bounds */
  bbox: SpriteBounds;
}
export interface SpriteInfo {
  name: string;
  width: number;
  height: number;
  /** Each different, and different again when a frame's image changes */
  frameUrls: string[];
  properties: SpriteProperties;
  /** The names of the project's texture groups */
  textureGroups: string[];
  /** The texture group assigned by the Stitch config, if any */
  assignment?: {
    /** The assigned folder */
    folder: string;
    group: string;
  };
  /** The zoom chosen by the user, if any (in screen pixels per sprite pixel) */
  zoom: number | null;
  /**
   * The limits of how wide it's shown when the user hasn't chosen a zoom, in
   * CSS pixels. 0 for no limit.
   */
  initialWidths: { min: number; max: number };
}
export interface SpriteMessage {
  kind: 'sprite';
  sprite: SpriteInfo;
  /** The `edit` of the latest edit that has been saved (or at least handled) */
  savedEdit?: number;
  /** The `edit` of the latest zoom that has been saved */
  savedZoom?: number;
}
export interface SpriteEditMessage {
  kind: 'edit';
  /** Identifies this edit */
  edit: number;
  /** The edited sprite's name */
  name: string;
  changes: Partial<SpriteProperties>;
}
export interface SpriteZoomMessage {
  kind: 'zoom';
  /** Identifies this change */
  edit: number;
  /** The shown sprite's name */
  name: string;
  /** Null to go back to the initial zoom */
  zoom: number | null;
}
/** Things to do for the shown sprite */
export interface SpriteActionMessage {
  kind: AssetEditorAction | 'open-ide';
  /** The shown sprite's name */
  name: string;
}
export type SpriteEditorPosts =
  | WebviewReadyMessage
  | SpriteEditMessage
  | SpriteZoomMessage
  | SpriteActionMessage;

/** The properties of a sound that can be edited, named as in its yy file */
export interface SoundProperties {
  /** From 0 to 1 */
  volume: number;
  /** A `SoundCompression` */
  compression: number;
  /** For OGG files: 0 to only convert if needed, 1 to always convert */
  conversionMode: number;
  /** A `SoundChannel` (called `type` before GameMaker 2024.1400) */
  channelFormat: number;
  /** A `SoundSampleRate` */
  sampleRate: number;
  /** A `SoundBitDepth` */
  bitDepth: number;
  /** From 0 to 10 (since GameMaker 2024.1400) */
  compressionQuality: number;
  /** The name of its audio group */
  audioGroup: string;
  /**
   * Where its file goes, relative to the game's bundle (since GameMaker
   * 2024.1400)
   */
  exportDir: string;
}
export interface SoundInfo {
  name: string;
  /** The audio file, if it has one */
  file?: {
    name: string;
    /** Different when the file changes */
    url: string;
    /** In bytes */
    size: number;
  };
  properties: SoundProperties;
  /** Properties that the sound's yy format doesn't have */
  unsupported: (keyof SoundProperties)[];
  /** The names of the project's audio groups */
  audioGroups: string[];
  /** The audio group assigned by the Stitch config, if any */
  assignment?: {
    /** The assigned folder */
    folder: string;
    group: string;
  };
}
export interface SoundMessage {
  kind: 'sound';
  sound: SoundInfo;
  /** The `edit` of the latest edit that has been saved (or at least handled) */
  savedEdit?: number;
}
export interface SoundEditMessage {
  kind: 'edit';
  /** Identifies this edit */
  edit: number;
  /** The edited sound's name */
  name: string;
  changes: Partial<SoundProperties>;
}
/** Things to do for the shown sound */
export interface SoundActionMessage {
  kind:
    | AssetEditorAction
    /** Show the audio file in the OS's file manager */
    | 'reveal-file';
  /** The shown sound's name */
  name: string;
}
export type SoundEditorPosts =
  WebviewReadyMessage | SoundEditMessage | SoundActionMessage;

export interface SpineInfo {
  name: string;
  width: number;
  height: number;
  xorigin: number;
  yorigin: number;
  /** Name of the atlas file */
  atlas: string;
  /** Name of the JSON file */
  json: string;
  /** The content of each file (including images), by name */
  dataUris: Record<string, string>;
  summary: {
    slotNames: string[];
    animations: {
      name: string;
      duration: number;
      events: {
        /** Spine leaves this out when it's 0 */
        time?: number;
        name: string;
      }[];
    }[];
  };
}
export interface SpineMessage {
  kind: 'spine';
  sprite: SpineInfo;
}
export interface SpineErrorMessage {
  kind: 'error';
  message: string;
}

/** The messages for each view, by the name of its page in the `webviews` project */
export interface WebviewMessages {
  igor: {
    toWebview: IgorWebviewExtensionPosts;
    toExtension: IgorWebviewPosts;
  };
  releases: {
    toWebview: ReleasesMessage;
    toExtension:
      WebviewReadyMessage | SetVersionMessage | OpenChannelsSettingMessage;
  };
  'sprite-editor': {
    toWebview: SpriteMessage;
    toExtension: SpriteEditorPosts;
  };
  'sound-editor': {
    toWebview: SoundMessage;
    toExtension: SoundEditorPosts;
  };
  'spine-viewer': {
    toWebview: SpineMessage | SpineErrorMessage;
    toExtension: WebviewReadyMessage;
  };
}
