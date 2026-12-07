/**
 * The Stitch-specific parts of the language server's protocol: its
 * initialization options, settings, and custom `stitch/*` messages.
 *
 * This module has no runtime dependencies, so clients can import it without
 * pulling in the server.
 */
import type { StitchConfigInput } from '@bscotch/stitch-config';

/**
 * Stitch config values (see `@bscotch/stitch-config`) from the client, e.g.
 * the editor's settings. They take precedence over the project's config
 * files, so only include what the user has actually set. Settings the server
 * doesn't use are ignored.
 */
export type GmlServerSettings = StitchConfigInput;

/** The `initializationOptions` the server expects */
export interface GmlServerInitializationOptions {
  /**
   * Absolute path to the project's `.yyp` file. If not given, the server
   * loads the project that the workspace folder is in, or else the only
   * project inside it.
   */
  yypPath?: string;
  /**
   * Whether the server should watch the project's files for changes. Set
   * this if the client doesn't send `workspace/didChangeWatchedFiles`
   * notifications for the project's files (`.yyp`, `.yy` and `.gml`).
   * @default true if the client doesn't advertise support for them
   */
  watchFiles?: boolean;
  /**
   * `GmlSpec.xml` files to load built-in functions, variables and constants
   * from. Defaults to the spec bundled with the server.
   */
  specs?: string[];
  settings?: GmlServerSettings;
}

//#region Custom messages

/** Server → client notification: what the server is doing */
export const statusNotification = 'stitch/status';
export interface StatusParams {
  state: 'loading' | 'ready' | 'error';
  message?: string;
  /** When ready: how many GML files were analyzed, and how long it took */
  files?: number;
  ms?: number;
}

/**
 * Client → server request: describe the symbol at a position, e.g. to decide
 * which commands apply to it.
 */
export const symbolInfoRequest = 'stitch/symbolInfo';
export interface SymbolInfoParams {
  textDocument: { uri: string };
  position: { line: number; character: number };
}
export interface SymbolInfo {
  name: string;
  /** e.g. `function`, `variable`, `asset`, `enum` */
  kind: string;
  native: boolean;
  /** For assets, their kind (`sprites`, `sounds`, ...) */
  assetKind?: string;
  /** The symbol's type, in Feather notation (e.g. `Real|String`) */
  type: string;
  /** For constructors, the type of the struct they create (e.g. `Struct.Foo`) */
  constructs?: string;
  /** For functions and constructors, what calling them returns */
  returns?: string;
  deprecated?: boolean;
}

/**
 * Client → server request: the code edits that rename every reference to an
 * asset. Ask *before* renaming the asset's files, and apply the edits before
 * or after the rename (they only touch code that refers to the asset).
 *
 * Returns an LSP `WorkspaceEdit`. Fails (with `InvalidRequest`) if the new
 * name is invalid or already used by a global symbol.
 */
export const assetRenameEditsRequest = 'stitch/assetRenameEdits';
export interface AssetRenameEditsParams {
  name: string;
  newName: string;
}

/**
 * Client → server notification: which document is in the active editor
 * (`uri: null` when none is). Workspace symbols include its local variables.
 */
export const activeDocumentNotification = 'stitch/activeDocument';
export interface ActiveDocumentParams {
  uri: string | null;
}

/**
 * Client → server request: the names of the global symbols the project
 * defines (functions, constructors, macros, enums, global variables and
 * assets; not built-ins). Returns `string[]`.
 */
export const globalNamesRequest = 'stitch/globalNames';

/**
 * Client → server request: the dependencies between the project's assets
 * found in its code, e.g. to check what uses an asset before deleting it.
 *
 * Returns `AssetDependency[]` (see `@bscotch/gamemaker-project`), or `null`
 * if the project isn't loaded.
 */
export const codeDependenciesRequest = 'stitch/codeDependencies';

/**
 * Client → server request: the global functions and constructors whose
 * parameter and return types mention the given types. A type is a pattern:
 * it matches more specific types (`Asset` matches `Asset.GMSprite`), ignores
 * type arguments (`Array` matches `Array<Real>`), also matches the items of
 * arrays, and can use `*` wildcards (`Id.Ds*`). Untyped parameters never
 * match.
 *
 * Returns `FunctionInfo[]`, the project's own first, then by name.
 */
export const findFunctionsRequest = 'stitch/findFunctions';
export interface FindFunctionsParams {
  /** Each must match the type of at least one parameter */
  takes?: string[];
  /** Must match the return type */
  returns?: string;
  /** Include built-in functions. @default false */
  includeNative?: boolean;
}
export interface FunctionInfo {
  name: string;
  kind: 'function' | 'constructor';
  /** e.g. `add(p: Struct.Point): Real` */
  signature: string;
  /** The first sentence of its description */
  summary?: string;
  native: boolean;
  deprecated?: boolean;
  /** Where it's declared, for project functions (an LSP `Location`) */
  location?: {
    uri: string;
    range: {
      start: { line: number; character: number };
      end: { line: number; character: number };
    };
  };
}

//#endregion

/** The semantic token types the server uses, in legend order */
export const semanticTokenTypes = [
  'function',
  'variable',
  'enum',
  'macro',
  'class',
  'enumMember',
  'parameter',
  'property',
] as const;

/** The semantic token modifiers the server uses, in legend order */
export const semanticTokenModifiers = [
  'readonly',
  'defaultLibrary',
  'declaration',
  'static',
  'deprecated',
  'local',
  'asset',
  'global',
] as const;
