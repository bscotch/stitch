/**
 * The Stitch-specific parts of the language server's protocol: its
 * initialization options, settings, and custom `stitch/*` messages.
 *
 * This module has no dependencies, so clients can import it without pulling
 * in the server.
 */

export type DiagnosticLevel = 'error' | 'warning' | 'info' | 'hint' | 'off';

export type FormatPreset = 'standard' | 'bscotch';

/**
 * Weights of the signals that order completions. Each signal scores a
 * completion from 0 to 1, and completions with higher weighted totals come
 * first. A weight of 0 turns its signal off.
 */
export interface CompletionRanking {
  /**
   * In a function call's arguments, symbols whose type matches the
   * parameter's type (e.g. sprites for a sprite parameter). @default 4
   */
  expectedType?: number;
  /**
   * How close the symbol's scope is: locals and parameters, then instance
   * variables, then project globals, then built-ins. @default 2
   */
  scope?: number;
  /** Symbols declared or referenced in the lines just above. @default 2 */
  nearby?: number;
  /** How many lines above count as nearby. @default 15 */
  nearbyLines?: number;
  /** Symbols declared in the same file (e.g. the same Script). @default 1 */
  sameFile?: number;
  /** Symbols declared in other files edited recently. @default 1 */
  recentEdit?: number;
  /** How many minutes an edit counts as recent. @default 10 */
  recentEditMinutes?: number;
}

/** Settings that change how the server behaves. All are optional. */
export interface GmlServerSettings {
  diagnostics?: {
    /**
     * Asset-tree folders (e.g. `Libraries/Vendor`) whose files get no
     * diagnostics.
     */
    suppressGroups?: string[];
    /** Undeclared variables with these prefixes are assumed to exist */
    autoDeclaredGlobalsPrefixes?: string[];
    /** Global functions, constructors, etc. without doc comments. @default 'off' */
    missingDocs?: DiagnosticLevel;
    /** Mixed operators without parentheses. @default 'off' */
    mixedOperators?: DiagnosticLevel;
    /** Calls where more than one argument has side effects. @default 'off' */
    argumentEvaluationOrder?: DiagnosticLevel;
    /** Arguments whose types clearly don't match. @default 'warning' */
    argumentTypes?: DiagnosticLevel;
    /** Uses of deprecated functions, variables and constants. @default 'hint' */
    deprecated?: DiagnosticLevel;
  };
  format?: {
    /** @default 'bscotch' */
    preset?: FormatPreset;
  };
  completion?: {
    /**
     * Symbols with this prefix are left out of completions, unless they're
     * declared in the same file.
     */
    ignoredPrefix?: string | null;
    /** How completions are ordered when they match what's typed equally well */
    ranking?: CompletionRanking;
  };
  workspaceSymbols?: {
    /** Include object, constructor and mixin variables. @default true */
    includeInstanceVariables?: boolean;
    /** Include the local variables of the active file. @default true */
    includeLocalVariables?: boolean;
    /** @default 30 */
    maxResults?: number;
  };
  /**
   * How long to wait (ms) after an edit before re-analyzing. Requests that
   * need up-to-date results don't wait. @default 50
   */
  analysisDelay?: number;
}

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
