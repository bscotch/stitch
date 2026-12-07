/**
 * The language server: LSP handlers, document syncing, and scheduling of
 * analysis and diagnostics for one GameMaker project.
 */
import { defaultStitchConfig, type StitchConfig } from '@bscotch/stitch-config';
import { resolveProject } from '@bscotch/gamemaker-project';
import { ids, listCodeDependencies } from '@bscotch/gml-parser';
import { TextDocument } from 'vscode-languageserver-textdocument';
import {
  ErrorCodes,
  ResponseError,
  TextDocuments,
  TextDocumentSyncKind,
  type CancellationToken,
  type Connection,
  type InitializeParams,
  type InitializeResult,
  type TextDocumentPositionParams,
} from 'vscode-languageserver/node';
import {
  assetRenameEdits,
  completions,
  definition,
  diagnostics,
  documentSymbols,
  formatDocument,
  hover,
  incomingCalls,
  outgoingCalls,
  prepareCallHierarchy,
  prepareRename,
  references,
  rename,
  RenameError,
  semanticTokens,
  signatureHelp,
  symbolInfo,
  typeDefinition,
  workspaceSymbols,
  findFunctions,
} from './features.ts';
import {
  activeDocumentNotification,
  assetRenameEditsRequest,
  codeDependenciesRequest,
  findFunctionsRequest,
  globalNamesRequest,
  semanticTokenModifiers,
  semanticTokenTypes,
  statusNotification,
  symbolInfoRequest,
  type ActiveDocumentParams,
  type AssetRenameEditsParams,
  type FindFunctionsParams,
  type GmlServerInitializationOptions,
  type GmlServerSettings,
  type StatusParams,
  type SymbolInfoParams,
} from './protocol.ts';
import { ProjectSession } from './session.ts';
import { pathToUri, uriToPath } from './uri.ts';

/** How long to wait after the last change before re-checking every file's diagnostics */
const FULL_DIAGNOSTICS_DELAY = 750;

/** Ways for the program hosting the server to fill in what clients don't provide */
export interface GmlServerHost {
  /**
   * Find the `GmlSpec.xml` files for a project, when the client doesn't
   * provide any. (E.g. by finding the project's runtime.) Return none to
   * use the spec bundled with the server.
   */
  findSpecs?: (yypPath: string) => Promise<string[]>;
}

export class GmlLanguageServer {
  readonly connection: Connection;
  readonly documents = new TextDocuments(TextDocument);
  protected options: GmlServerInitializationOptions | undefined;
  /** Where to look for the project, if the client doesn't say which to load */
  protected rootDir: string | undefined;
  /** Whether to watch the project's files (instead of relying on the client) */
  protected watchFiles = false;
  protected stopWatching: (() => void) | undefined;
  /** Stops following the project's Stitch config */
  protected stopFollowingConfig: (() => void) | undefined;
  protected settings: GmlServerSettings = {};
  /** Resolves once the latest settings are part of the project's config */
  protected settingsApplied: Promise<void> = Promise.resolve();
  /** When each file was last edited in the editor (ms since epoch), by id */
  protected recentEdits = new Map<string, number>();
  /** Documents just opened, whose next content change isn't an edit */
  protected justOpened = new Set<string>();
  protected session: ProjectSession | undefined;
  /** Resolves once the project has loaded (to undefined if it couldn't be) */
  protected loading: Promise<ProjectSession | undefined> | undefined;
  protected updateTimer: NodeJS.Timeout | undefined;
  protected fullDiagnosticsTimer: NodeJS.Timeout | undefined;
  /** The diagnostics last published for each file (as JSON), by file id */
  protected readonly published = new Map<string, string>();
  protected canRefreshSemanticTokens = false;
  /** The document in the client's active editor */
  protected activeUri: string | null = null;
  protected disposed = false;

  readonly host: GmlServerHost;

  constructor(connection: Connection, host: GmlServerHost = {}) {
    this.connection = connection;
    this.host = host;
    this.documents.listen(connection);
    this.registerHandlers();
  }

  //#region Lifecycle

  protected initialize(params: InitializeParams): InitializeResult {
    const options = (params.initializationOptions ??
      {}) as GmlServerInitializationOptions;
    const root =
      params.workspaceFolders?.[0]?.uri ?? params.rootUri ?? undefined;
    this.rootDir =
      (root && uriToPath(root)) || params.rootPath || process.cwd();
    this.options = options;
    this.settings = options.settings ?? {};
    // Clients that can't send file changes (or don't say they can) need the
    // server to watch for them.
    this.watchFiles =
      options.watchFiles ??
      !params.capabilities.workspace?.didChangeWatchedFiles;
    this.canRefreshSemanticTokens =
      !!params.capabilities.workspace?.semanticTokens?.refreshSupport;
    return {
      capabilities: {
        textDocumentSync: TextDocumentSyncKind.Incremental,
        hoverProvider: true,
        completionProvider: {
          triggerCharacters: ['.', '{', '<', '|', '@'],
        },
        signatureHelpProvider: {
          triggerCharacters: ['(', ','],
          retriggerCharacters: [','],
        },
        definitionProvider: true,
        typeDefinitionProvider: true,
        referencesProvider: true,
        renameProvider: { prepareProvider: true },
        semanticTokensProvider: {
          legend: {
            tokenTypes: [...semanticTokenTypes],
            tokenModifiers: [...semanticTokenModifiers],
          },
          full: true,
        },
        workspaceSymbolProvider: true,
        documentSymbolProvider: true,
        callHierarchyProvider: true,
        documentFormattingProvider: true,
      },
      serverInfo: { name: 'gml-language-server' },
    };
  }

  /** Load the project. Requests made while loading wait for it. */
  protected load(): Promise<ProjectSession | undefined> {
    const options = this.options!;
    this.status({ state: 'loading', message: 'Loading project...' });
    const started = Date.now();
    this.loading = this.openSession(options).then(
      (session) => {
        if (this.disposed) {
          session.dispose();
          return undefined;
        }
        this.session?.dispose();
        this.stopWatching?.();
        this.stopFollowingConfig?.();
        this.session = session;
        if (this.watchFiles) this.stopWatching = session.project.watch();
        this.stopFollowingConfig = session.project.on('configChanged', () =>
          this.applySettings(),
        );
        this.status({
          state: 'ready',
          files: session.fileIds.length,
          ms: Date.now() - started,
        });
        this.publishAllDiagnostics();
        this.refreshSemanticTokens();
        return session;
      },
      (err: Error) => {
        this.connection.console.error(
          `Could not load the project: ${err.stack ?? err.message}`,
        );
        this.status({ state: 'error', message: err.message });
        return undefined;
      },
    );
    return this.loading;
  }

  protected async openSession(
    options: GmlServerInitializationOptions,
  ): Promise<ProjectSession> {
    const yypPath = options.yypPath || (await resolveProject(this.rootDir!));
    let specs = options.specs;
    if (!specs?.length && this.host.findSpecs) {
      specs = await this.host.findSpecs(yypPath).catch((err: Error) => {
        this.connection.console.warn(
          `Could not find the project's GmlSpec files: ${err.message}`,
        );
        return undefined;
      });
    }
    this.connection.console.info(
      `Loading ${yypPath} using ${specs?.length ? specs.join(', ') : 'the bundled GmlSpec'}`,
    );
    return await ProjectSession.open(yypPath, {
      specs,
      settings: this.settings,
      openText: (file) => this.openText(file),
      onError: (err) => this.connection.console.warn(String(err.message)),
      onDirty: () => this.scheduleUpdate(),
    });
  }

  dispose() {
    this.disposed = true;
    this.stopWatching?.();
    this.stopFollowingConfig?.();
    clearTimeout(this.updateTimer);
    clearTimeout(this.fullDiagnosticsTimer);
    this.session?.dispose();
  }

  protected status(params: StatusParams) {
    void this.connection.sendNotification(statusNotification, params);
  }

  //#endregion

  //#region Documents and updates

  protected openText(file: string): string | undefined {
    return this.documents.get(pathToUri(file))?.getText();
  }

  protected get openFileIds(): string[] {
    const session = this.session;
    if (!session) return [];
    return this.documents
      .keys()
      .map((uri) => uriToPath(uri))
      .map((file) => (file ? session.fileIdOf(file) : undefined))
      .filter((id): id is string => !!id);
  }

  protected scheduleUpdate() {
    clearTimeout(this.updateTimer);
    this.updateTimer = setTimeout(
      () => void this.update(),
      this.config.analysisDelay,
    );
  }

  /** Bring the analysis up to date and publish what changed */
  protected async update(): Promise<void> {
    clearTimeout(this.updateTimer);
    const session = this.session;
    if (!session) return;
    let result;
    try {
      result = await session.update();
    } catch (err) {
      this.connection.console.error(
        `Analysis failed: ${(err as Error).stack ?? err}`,
      );
      return;
    }
    for (const id of result.removed) {
      this.published.delete(id);
      void this.connection.sendDiagnostics({
        uri: pathToUri(session.pathOf(id)),
        diagnostics: [],
      });
    }
    if (!result.checked.size && !result.touched.size) return;
    // Changed and open files right away, the rest once things settle
    this.publishDiagnostics(
      new Set([...result.checked, ...result.touched, ...this.openFileIds]),
    );
    this.scheduleFullDiagnostics();
    this.refreshSemanticTokens();
  }

  /**
   * Wait for loading, and for any pending changes (to settings or files) to
   * be applied
   */
  protected async ready(): Promise<ProjectSession | undefined> {
    await this.settingsApplied;
    const session = await this.loading;
    if (session?.hasPendingChanges) await this.update();
    return session;
  }

  protected refreshSemanticTokens() {
    if (!this.canRefreshSemanticTokens) return;
    void this.connection.languages.semanticTokens
      .refresh()
      .catch(() => undefined);
  }

  //#endregion

  //#region Diagnostics

  protected publishDiagnostics(fileIds: Iterable<string>, force = false) {
    const session = this.session;
    if (!session) return;
    for (const id of fileIds) {
      if (!session.sourceFile(id)) continue;
      const result = diagnostics(session, id);
      const json = JSON.stringify(result);
      if (!force && this.published.get(id) === json) continue;
      if (!result.length && !this.published.has(id) && !force) continue;
      this.published.set(id, json);
      void this.connection.sendDiagnostics({
        uri: pathToUri(session.pathOf(id)),
        diagnostics: result,
      });
    }
  }

  protected publishAllDiagnostics(force = false) {
    clearTimeout(this.fullDiagnosticsTimer);
    if (this.session) this.publishDiagnostics(this.session.fileIds, force);
  }

  protected scheduleFullDiagnostics() {
    clearTimeout(this.fullDiagnosticsTimer);
    this.fullDiagnosticsTimer = setTimeout(
      () => this.publishAllDiagnostics(),
      FULL_DIAGNOSTICS_DELAY,
    );
  }

  //#endregion

  //#region Settings

  /** The Stitch config in effect: the project's, once it has loaded */
  protected get config(): StitchConfig {
    return this.session?.project.config ?? defaultStitchConfig;
  }

  /**
   * The client's settings take precedence over the project's config files.
   * The project reports a config change if that changes anything.
   */
  protected changeSettings(settings: GmlServerSettings): Promise<void> {
    this.settings = settings ?? {};
    const apply = async () => {
      const session = await this.loading;
      if (!session || session !== this.session) return;
      await session.project.setConfigOverrides(this.settings);
    };
    this.settingsApplied = this.settingsApplied.then(apply).catch(() => {});
    return this.settingsApplied;
  }

  /** Apply changes to the project's Stitch config */
  protected async applySettings() {
    const session = await this.loading;
    if (!session || session !== this.session) return;
    const prefixes =
      session.project.config.diagnostics.autoDeclaredGlobalsPrefixes;
    if (
      JSON.stringify(prefixes) !==
      JSON.stringify(session.autoDeclareGlobalsPrefixes)
    ) {
      // Changes how files are checked, so start over
      await this.load();
      return;
    }
    this.publishAllDiagnostics(true);
  }

  //#endregion

  //#region Handlers

  /**
   * Run a handler for a position in a project GML file, once the file's
   * analysis is up to date. Returns `fallback` for other files.
   */
  protected async atPosition<T, F>(
    params: TextDocumentPositionParams,
    fallback: F,
    fn: (session: ProjectSession, fileId: string, offset: number) => T,
    token?: CancellationToken,
  ): Promise<T | F> {
    const session = await this.ready();
    if (!session || token?.isCancellationRequested) return fallback;
    const file = uriToPath(params.textDocument.uri);
    const fileId = file ? session.fileIdOf(file) : undefined;
    if (!fileId) return fallback;
    if (session.isStale(fileId)) {
      session.markDirty(file!);
      await this.update();
    }
    const lines = session.analyzer.getFile(fileId)?.lines;
    if (!lines) return fallback;
    return fn(session, fileId, lines.offsetAt(params.position));
  }

  protected registerHandlers() {
    const { connection, documents } = this;

    connection.onInitialize((params) => this.initialize(params));
    connection.onInitialized(() => void this.load());
    connection.onShutdown(() => this.dispose());
    connection.onDidChangeConfiguration((params) => {
      // (Some clients send `null` for settings they don't manage)
      if (params.settings && typeof params.settings === 'object') {
        void this.changeSettings(params.settings as GmlServerSettings);
      }
    });

    // Keep up with the editor's documents and the file system
    documents.onDidOpen((e) => this.justOpened.add(e.document.uri));
    documents.onDidChangeContent((e) => {
      const file = uriToPath(e.document.uri);
      if (file) this.session?.markDirty(file);
      // (Opening a document also counts as a content change)
      if (this.justOpened.delete(e.document.uri)) return;
      const fileId = file ? this.session?.fileIdOf(file) : undefined;
      if (fileId) this.recentEdits.set(fileId, Date.now());
    });
    documents.onDidClose((e) => {
      const file = uriToPath(e.document.uri);
      // Back to what's on disk
      if (file) this.session?.markDirty(file);
    });
    connection.onDidChangeWatchedFiles((params) => {
      const files = params.changes
        .map((c) => uriToPath(c.uri))
        .filter((f): f is string => !!f);
      this.session?.project.notifyChanged(files);
    });

    connection.onHover((params, token) =>
      this.atPosition(params, null, hover, token),
    );
    connection.onDefinition((params, token) =>
      this.atPosition(params, [], definition, token),
    );
    connection.onTypeDefinition((params, token) =>
      this.atPosition(params, [], typeDefinition, token),
    );
    connection.onReferences((params, token) =>
      this.atPosition(
        params,
        [],
        (session, fileId, offset) =>
          references(
            session,
            fileId,
            offset,
            params.context.includeDeclaration,
          ),
        token,
      ),
    );
    connection.onSignatureHelp((params, token) =>
      this.atPosition(params, null, signatureHelp, token),
    );
    connection.onCompletion((params, token) =>
      this.atPosition(
        params,
        null,
        (session, fileId, offset) =>
          completions(
            session,
            fileId,
            offset,
            params.context?.triggerCharacter,
            { recentEdits: this.recentEdits },
          ),
        token,
      ),
    );
    connection.onPrepareRename((params) =>
      this.atPosition(params, null, (session, fileId, offset) =>
        this.asRenameResult(() => prepareRename(session, fileId, offset)),
      ),
    );
    connection.onRenameRequest((params) =>
      this.atPosition(params, null, (session, fileId, offset) =>
        this.asRenameResult(() =>
          rename(session, fileId, offset, params.newName),
        ),
      ),
    );
    connection.languages.semanticTokens.on(async (params) => {
      const session = await this.ready();
      const file = uriToPath(params.textDocument.uri);
      const fileId = file && session?.fileIdOf(file);
      if (!session || !fileId) return { data: [] };
      if (session.isStale(fileId)) {
        session.markDirty(file);
        await this.update();
      }
      return semanticTokens(session, fileId);
    });
    connection.onDocumentSymbol(async (params) => {
      const session = await this.ready();
      const file = uriToPath(params.textDocument.uri);
      const fileId = file && session?.fileIdOf(file);
      if (!session || !fileId) return [];
      if (session.isStale(fileId)) {
        session.markDirty(file);
        await this.update();
      }
      return documentSymbols(session, fileId);
    });
    connection.languages.callHierarchy.onPrepare((params, token) =>
      this.atPosition(params, null, prepareCallHierarchy, token),
    );
    connection.languages.callHierarchy.onIncomingCalls(async (params) => {
      const session = await this.ready();
      return session ? incomingCalls(session, params.item) : [];
    });
    connection.languages.callHierarchy.onOutgoingCalls(async (params) => {
      const session = await this.ready();
      return session ? outgoingCalls(session, params.item) : [];
    });
    connection.onWorkspaceSymbol(async (params) => {
      const session = await this.ready();
      if (!session) return [];
      const activeFile = this.activeUri ? uriToPath(this.activeUri) : undefined;
      return workspaceSymbols(
        session,
        params.query,
        activeFile ? session.fileIdOf(activeFile) : undefined,
      );
    });
    connection.onDocumentFormatting((params) => {
      const document = documents.get(params.textDocument.uri);
      if (!document) return null;
      const { edits, error } = formatDocument(
        document.getText(),
        this.config.format.preset,
      );
      if (error) {
        connection.console.warn(`Not formatting: ${error}`);
      }
      return edits;
    });

    // Stitch's own requests
    connection.onRequest(symbolInfoRequest, (params: SymbolInfoParams) =>
      this.atPosition(params, null, symbolInfo),
    );
    connection.onNotification(
      activeDocumentNotification,
      (params: ActiveDocumentParams) => {
        this.activeUri = params.uri;
      },
    );
    connection.onRequest(globalNamesRequest, () => this.globalNames());
    connection.onRequest(
      findFunctionsRequest,
      async (params: FindFunctionsParams) => {
        const session = await this.ready();
        if (!session) return [];
        return findFunctions(session, params ?? {});
      },
    );
    connection.onRequest(codeDependenciesRequest, async () => {
      const session = await this.ready();
      if (!session) return null;
      return listCodeDependencies(session.project, session.analyzer);
    });
    connection.onRequest(
      assetRenameEditsRequest,
      async (params: AssetRenameEditsParams) => {
        const session = await this.ready();
        if (!session) return { changes: {} };
        return this.asRenameResult(() =>
          assetRenameEdits(session, params.name, params.newName),
        );
      },
    );
  }

  protected async globalNames(): Promise<string[]> {
    const session = await this.ready();
    if (!session) return [];
    return session.analyzer.table
      .listMembers(ids.globalShape)
      .filter((s) => !s.native && (s.def || s.kind === 'asset'))
      .map((s) => s.name);
  }

  protected asRenameResult<T>(fn: () => T): T {
    try {
      return fn();
    } catch (err) {
      if (err instanceof RenameError) {
        throw new ResponseError(ErrorCodes.InvalidRequest, err.message);
      }
      throw err;
    }
  }

  //#endregion
}

/** Start a language server on a connection */
export function startServer(
  connection: Connection,
  host?: GmlServerHost,
): GmlLanguageServer {
  const server = new GmlLanguageServer(connection, host);
  connection.listen();
  return server;
}
