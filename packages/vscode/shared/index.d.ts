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

export interface SpriteInfo {
  name: string;
  width: number;
  height: number;
  xorigin: number;
  yorigin: number;
  /** Each different, and different again when a frame's image changes */
  frameUrls: string[];
  zoom: number;
}
export interface SpriteMessage {
  kind: 'sprite';
  sprite: SpriteInfo;
  /** The `edit` of the latest edit that has been saved (or at least handled) */
  savedEdit?: number;
}
export interface SpriteEditMessage {
  kind: 'edit';
  /** Identifies this edit */
  edit: number;
  /** The edited sprite's name */
  name: string;
  xorigin: number;
  yorigin: number;
  zoom: number;
}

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
    toExtension: WebviewReadyMessage | SpriteEditMessage;
  };
  'spine-viewer': {
    toWebview: SpineMessage | SpineErrorMessage;
    toExtension: WebviewReadyMessage;
  };
}
