import type { GameConsoleStyle } from '@bscotch/stitch-config';

export interface IgorWebviewLog {
  kind: 'stdout' | 'stderr';
  message: string;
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
export interface IgorWebviewExtensionPostLogs {
  kind: 'log';
  logs: IgorWebviewLog[];
}
/** The view just loaded and is listening for messages, so it needs everything it should show */
export interface WebviewReadyMessage {
  kind: 'ready';
}
export interface WebviewOpenAssetMessage {
  kind: 'open';
  type: 'scripts' | 'objects';
  asset: string;
  event?: string;
  line?: number;
}
/** Everything about the latest run, replacing whatever the view has */
export interface IgorSnapshotMessage {
  kind: 'snapshot';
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
export interface ToggleLineWrap {
  kind: 'toggle-line-wrap';
}

export type IgorWebviewExtensionPosts =
  | IgorSnapshotMessage
  | IgorExitedMessage
  | IgorWebviewExtensionPostConfig
  | IgorWebviewExtensionPostRun
  | IgorWebviewExtensionPostLogs
  | ToggleLineWrap
  | ToggleSearchMessage;
export type IgorWebviewPosts = WebviewReadyMessage | WebviewOpenAssetMessage;

/** The messages for each view, by the name of its page in the `webviews` project */
export interface WebviewMessages {
  igor: {
    toWebview: IgorWebviewExtensionPosts;
    toExtension: IgorWebviewPosts;
  };
}
