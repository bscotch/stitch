import type { AssetDependency } from '@bscotch/gamemaker-project';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { after, afterEach, before, describe, it } from 'node:test';
import {
  CompletionItemKind,
  createConnection,
  createProtocolConnection,
  StreamMessageReader,
  StreamMessageWriter,
  SymbolKind,
  type CallHierarchyIncomingCall,
  type CallHierarchyItem,
  type CallHierarchyOutgoingCall,
  type CompletionItem,
  type DocumentSymbol,
  type Hover,
  type Location,
  type ProtocolConnection,
  type PublishDiagnosticsParams,
  type SignatureHelp,
  type SymbolInformation,
  type TextEdit,
  type WorkspaceEdit,
} from 'vscode-languageserver/node';
import {
  activeDocumentNotification,
  assetRenameEditsRequest,
  codeDependenciesRequest,
  findFunctionsRequest,
  globalNamesRequest,
  statusNotification,
  symbolInfoRequest,
  type FunctionInfo,
  type GmlServerInitializationOptions,
  type StatusParams,
  type SymbolInfo,
} from './protocol.ts';
import {
  startServer,
  type GmlLanguageServer,
  type GmlServerHost,
} from './server.ts';
import { pathToUri } from './uri.ts';

const sampleProject = path.resolve(
  import.meta.dirname,
  '../../parser/samples/project',
);

interface TestClient {
  connection: ProtocolConnection;
  server: GmlLanguageServer;
  dir: string;
  uri(file: string): string;
  /** The latest diagnostics for a file */
  diagnostics: Map<string, PublishDiagnosticsParams>;
  statuses: StatusParams[];
  /** Resolves when the server reports a status in this state */
  waitForStatus(state: StatusParams['state']): Promise<StatusParams>;
  /** Wait for a diagnostics notification for a file that passes a check */
  waitForDiagnostics(
    file: string,
    check: (params: PublishDiagnosticsParams) => boolean,
  ): Promise<PublishDiagnosticsParams>;
  open(file: string, text?: string): Promise<string>;
  /** The position of the `n`th occurrence of `needle` in a text (plus an offset into it) */
  positionIn(
    text: string,
    needle: string,
    n?: number,
    delta?: number,
  ): { line: number; character: number };
}

interface StartOptions {
  /** Initialization options other than the default `yypPath` and settings */
  init?: Partial<GmlServerInitializationOptions>;
  /** Don't send a `yypPath`, so that the server must find the project */
  findProject?: boolean;
  /** Client capabilities for `workspace` (besides semantic tokens) */
  workspace?: Record<string, unknown>;
  host?: GmlServerHost;
}

async function startClient(options: StartOptions = {}): Promise<TestClient> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gml-ls-'));
  await fs.cp(sampleProject, dir, { recursive: true });

  const toServer = new PassThrough();
  const toClient = new PassThrough();
  const server = startServer(
    createConnection(toServer, toClient),
    options.host,
  );
  const connection = createProtocolConnection(
    new StreamMessageReader(toClient),
    new StreamMessageWriter(toServer),
  );
  const diagnostics = new Map<string, PublishDiagnosticsParams>();
  const statuses: StatusParams[] = [];
  const statusWaiters: [string, (s: StatusParams) => void][] = [];
  const diagnosticWaiters: {
    uri: string;
    check: (p: PublishDiagnosticsParams) => boolean;
    resolve: (p: PublishDiagnosticsParams) => void;
  }[] = [];
  connection.onNotification(statusNotification, (params: StatusParams) => {
    statuses.push(params);
    for (const [state, resolve] of statusWaiters.splice(0)) {
      if (state === params.state) resolve(params);
      else statusWaiters.push([state, resolve]);
    }
  });
  connection.onNotification(
    'textDocument/publishDiagnostics',
    (params: PublishDiagnosticsParams) => {
      diagnostics.set(params.uri, params);
      for (const waiter of diagnosticWaiters.splice(0)) {
        if (waiter.uri === params.uri && waiter.check(params)) {
          waiter.resolve(params);
        } else diagnosticWaiters.push(waiter);
      }
    },
  );
  connection.onRequest('client/registerCapability', () => null);
  connection.onRequest('workspace/semanticTokens/refresh', () => null);
  connection.listen();

  const uri = (file: string) => pathToUri(path.join(dir, file));
  const client: TestClient = {
    connection,
    server,
    dir,
    uri,
    diagnostics,
    statuses,
    waitForStatus(state) {
      const done = statuses.find((s) => s.state === state);
      if (done) return Promise.resolve(done);
      return new Promise((resolve) => statusWaiters.push([state, resolve]));
    },
    waitForDiagnostics(file, check) {
      const current = diagnostics.get(uri(file));
      if (current && check(current)) return Promise.resolve(current);
      return new Promise((resolve) =>
        diagnosticWaiters.push({ uri: uri(file), check, resolve }),
      );
    },
    async open(file, text) {
      text ??= await fs.readFile(path.join(dir, file), 'utf8');
      await connection.sendNotification('textDocument/didOpen', {
        textDocument: { uri: uri(file), languageId: 'gml', version: 1, text },
      });
      return text;
    },
    positionIn(text, needle, n = 0, delta = 0) {
      let offset = -1;
      for (let i = 0; i <= n; i++) {
        offset = text.indexOf(needle, offset + 1);
        assert.ok(offset >= 0, `"${needle}" #${n} not found`);
      }
      offset += delta;
      const before = text.slice(0, offset).split(/\r?\n/);
      return { line: before.length - 1, character: before.at(-1)!.length };
    },
  };

  const initializationOptions: GmlServerInitializationOptions = {
    yypPath: options.findProject ? undefined : path.join(dir, 'project.yyp'),
    settings: { diagnostics: { suppressGroups: [] } },
    ...options.init,
  };
  await connection.sendRequest('initialize', {
    processId: null,
    rootUri: pathToUri(dir),
    capabilities: {
      workspace: {
        semanticTokens: { refreshSupport: true },
        ...(options.workspace ?? {
          // (Like VS Code)
          didChangeWatchedFiles: { dynamicRegistration: true },
        }),
      },
    },
    initializationOptions,
  });
  await connection.sendNotification('initialized', {});
  return client;
}

describe('GmlLanguageServer', function () {
  let client: TestClient;
  const script1 = 'scripts/Script1/Script1.gml';
  let script1Text: string;

  before(async function () {
    client = await startClient();
    const status = await client.waitForStatus('ready');
    assert.ok(status.files! > 10, 'Loads the project files');
    script1Text = await client.open(script1);
  });

  after(async function () {
    client.connection.dispose();
    client.server.dispose();
    await fs.rm(client.dir, { recursive: true, force: true });
  });

  const at = (needle: string, n = 0, delta = 1) => ({
    textDocument: { uri: client.uri(script1) },
    position: client.positionIn(script1Text, needle, n, delta),
  });

  it('publishes diagnostics for project files', function () {
    assert.ok(client.diagnostics.size > 0);
    for (const params of client.diagnostics.values()) {
      for (const d of params.diagnostics) {
        assert.equal(d.source, 'stitch');
        assert.ok(d.code);
      }
    }
  });

  it('provides hovers', async function () {
    const result: Hover | null = await client.connection.sendRequest(
      'textDocument/hover',
      at('global_function', 1),
    );
    assert.ok(result);
    const value = (result.contents as { value: string }).value;
    assert.match(value, /function global_function\(/);
    assert.match(value, /A global function!/);
  });

  it('goes to definitions, including assets', async function () {
    const defs: Location[] = await client.connection.sendRequest(
      'textDocument/definition',
      at('global_function', 1),
    );
    assert.equal(defs.length, 1);
    assert.equal(defs[0].uri, client.uri(script1));
    assert.deepEqual(
      defs[0].range.start,
      client.positionIn(script1Text, 'global_function'),
    );

    const objectDefs: Location[] = await client.connection.sendRequest(
      'textDocument/definition',
      at('o_parent'),
    );
    assert.equal(objectDefs.length, 1);
    assert.match(objectDefs[0].uri, /objects\/o_parent\//);
  });

  it('goes from event_inherited() to the parent event', async function () {
    const file = 'objects/o_child1/Create_0.gml';
    const text = await client.open(file);
    const defs: Location[] = await client.connection.sendRequest(
      'textDocument/definition',
      {
        textDocument: { uri: client.uri(file) },
        position: client.positionIn(text, 'event_inherited', 0, 1),
      },
    );
    assert.equal(defs.length, 1);
    assert.match(defs[0].uri, /objects\/o_parent\/Create_0\.gml$/);
  });

  it('finds references and renames symbols', async function () {
    const refs: Location[] = await client.connection.sendRequest(
      'textDocument/references',
      { ...at('global_function'), context: { includeDeclaration: true } },
    );
    assert.ok(refs.length >= 2);

    const range = await client.connection.sendRequest(
      'textDocument/prepareRename',
      at('global_function'),
    );
    assert.ok(range);
    const edit: WorkspaceEdit = await client.connection.sendRequest(
      'textDocument/rename',
      { ...at('global_function'), newName: 'renamed_function' },
    );
    const edits = Object.values(edit.changes!).flat();
    assert.equal(edits.length, refs.length);
    assert.ok(edits.every((e) => e.newText === 'renamed_function'));

    // Built-ins and assets can't be renamed, and say why
    const file = 'scripts/Withing/Withing.gml';
    const text = 'show_debug_message(o_parent);';
    await client.open(file, text);
    for (const [needle, reason] of [
      ['show_debug_message', /Built-in/],
      ['o_parent', /asset tree/],
    ] as const) {
      await assert.rejects(
        () =>
          client.connection.sendRequest('textDocument/prepareRename', {
            textDocument: { uri: client.uri(file) },
            position: client.positionIn(text, needle, 0, 1),
          }),
        reason,
      );
    }
    await client.connection.sendNotification('textDocument/didClose', {
      textDocument: { uri: client.uri(file) },
    });
  });

  it('completes symbols, doc tags and doc types', async function () {
    const file = 'scripts/Script1/Script1.gml';
    const text = script1Text + '\n/// @\n/// @param {Str} x\nglob';
    await client.connection.sendNotification('textDocument/didChange', {
      textDocument: { uri: client.uri(file), version: 2 },
      contentChanges: [{ text }],
    });
    const complete = (needle: string, delta: number, trigger?: string) =>
      client.connection.sendRequest('textDocument/completion', {
        textDocument: { uri: client.uri(file) },
        position: client.positionIn(text, needle, 0, delta),
        context: trigger
          ? { triggerKind: 2, triggerCharacter: trigger }
          : { triggerKind: 1 },
      }) as Promise<CompletionItem[] | null>;

    const symbols = await complete('\nglob', 5);
    assert.ok(symbols?.some((i) => i.label === 'global_function'));
    // Hidden extension members are callable, but not offered (as in GameMaker)
    const ext = await complete('\nglob', 1);
    assert.ok(ext?.some((i) => i.label === 'ext_visible_function'));
    assert.ok(!ext?.some((i) => i.label === 'ext_hidden_function'));
    assert.ok(!ext?.some((i) => i.label === 'EXT_HIDDEN_CONSTANT'));
    assert.ok(symbols?.some((i) => i.label === 'GLOBAL_SCRIPT_VAR'));
    for (const name of ['o_child1', 'sp_new', 'Room1', 'audiogroup_default']) {
      const asset = symbols?.find((i) => i.label === name);
      assert.equal(asset?.kind, CompletionItemKind.Reference, name);
    }

    const tags = await complete('/// @\n', 5, '@');
    assert.ok(tags?.some((i) => i.label === 'param'));

    const types = await complete('{Str', 4);
    assert.ok(types?.some((i) => i.label === 'String'));

    // Restore
    await client.connection.sendNotification('textDocument/didChange', {
      textDocument: { uri: client.uri(file), version: 3 },
      contentChanges: [{ text: script1Text }],
    });
  });

  describe('completion ranking', function () {
    const file = 'scripts/Script1/Script1.gml';
    const weightNames = [
      'expectedType',
      'scope',
      'nearby',
      'sameFile',
      'recentEdit',
    ] as const;

    /** Set the ranking settings, with only the given weights left on */
    const onlyWeights = async (weights: Record<string, number>) => {
      const ranking: Record<string, number> = {};
      for (const name of weightNames) ranking[name] = weights[name] ?? 0;
      await client.connection.sendNotification(
        'workspace/didChangeConfiguration',
        { settings: { completion: { ranking } } },
      );
    };

    /** Edit Script1, and get completion sort texts at a spot in the edit */
    const sortTexts = async (
      text: string,
      needle: string,
      delta = needle.length,
    ) => {
      await client.connection.sendNotification('textDocument/didChange', {
        textDocument: { uri: client.uri(file), version: 2 },
        contentChanges: [{ text }],
      });
      const items = (await client.connection.sendRequest(
        'textDocument/completion',
        {
          textDocument: { uri: client.uri(file) },
          position: client.positionIn(text, needle, 0, delta),
          context: { triggerKind: 1 },
        },
      )) as CompletionItem[] | null;
      assert.ok(items?.length);
      return new Map(items.map((i) => [i.label, i.sortText!]));
    };

    /** Whether `a` is listed before `b` */
    const listedBefore = (texts: Map<string, string>, a: string, b: string) => {
      assert.ok(texts.has(a), `${a} is listed`);
      assert.ok(texts.has(b), `${b} is listed`);
      return texts.get(a)! < texts.get(b)!;
    };

    afterEach(async function () {
      await client.connection.sendNotification(
        'workspace/didChangeConfiguration',
        { settings: {} },
      );
      await client.connection.sendNotification('textDocument/didChange', {
        textDocument: { uri: client.uri(file), version: 3 },
        contentChanges: [{ text: script1Text }],
      });
    });

    it('ranks by the expected argument type', async function () {
      const text = script1Text + '\ndraw_sprite();';
      // With the default weights
      const ranked = await sortTexts(text, 'draw_sprite(');
      assert.ok(listedBefore(ranked, 'sp_new', 'o_child1'), 'Sprites first');

      await onlyWeights({});
      const unranked = await sortTexts(text, 'draw_sprite(');
      assert.ok(listedBefore(unranked, 'o_child1', 'sp_new'), 'Alphabetical');
    });

    it('ranks by scope', async function () {
      const text = script1Text + '\nvar zz_local = 1;\nshow_debug_message();';
      await onlyWeights({ scope: 1 });
      const texts = await sortTexts(text, 'show_debug_message(');
      assert.ok(listedBefore(texts, 'zz_local', 'global_function'));
      assert.ok(
        listedBefore(texts, 'global_function', 'abs'),
        'Built-ins last',
      );
    });

    it('ranks symbols used in the lines above', async function () {
      const text =
        script1Text +
        '\nvar a_far = 1;' +
        '\n'.repeat(30) +
        'var z_near = 1;\n\nshow_debug_message();';
      await onlyWeights({ nearby: 1 });
      const texts = await sortTexts(text, 'show_debug_message(');
      assert.ok(listedBefore(texts, 'z_near', 'a_far'));

      await onlyWeights({});
      const unranked = await sortTexts(text, 'show_debug_message(');
      assert.ok(listedBefore(unranked, 'a_far', 'z_near'));
    });

    it('ranks symbols declared in the same file', async function () {
      const text = script1Text + '\nshow_debug_message();';
      await onlyWeights({ sameFile: 1 });
      const texts = await sortTexts(text, 'show_debug_message(');
      // (Script1 vs Complicated)
      assert.ok(listedBefore(texts, 'global_function', 'assert'));
    });

    it('ranks symbols declared in recently edited files', async function () {
      const futures = 'scripts/Futures/Futures.gml';
      const futuresText = await client.open(futures);
      await client.connection.sendNotification('textDocument/didChange', {
        textDocument: { uri: client.uri(futures), version: 2 },
        contentChanges: [{ text: futuresText + '\n' }],
      });
      await onlyWeights({ recentEdit: 1 });
      const text = script1Text + '\nshow_debug_message();';
      const texts = await sortTexts(text, 'show_debug_message(');
      // (Futures vs Complicated)
      assert.ok(listedBefore(texts, 'future_all', 'assert'));
      await client.connection.sendNotification('textDocument/didClose', {
        textDocument: { uri: client.uri(futures) },
      });
    });
  });

  it('provides signature help', async function () {
    const text = 'global_function(1, );';
    const file = 'scripts/Complicated/Complicated.gml';
    await client.open(file, text);
    const help: SignatureHelp | null = await client.connection.sendRequest(
      'textDocument/signatureHelp',
      {
        textDocument: { uri: client.uri(file) },
        position: { line: 0, character: text.indexOf(')') },
      },
    );
    assert.ok(help);
    assert.equal(help.activeParameter, 1);
    const signature = help.signatures[0];
    const [start, end] = signature.parameters![1].label as [number, number];
    assert.match(signature.label.slice(start, end), /^something_else\?/);
    await client.connection.sendNotification('textDocument/didClose', {
      textDocument: { uri: client.uri(file) },
    });
  });

  it('provides semantic tokens', async function () {
    const tokens: { data: number[] } = await client.connection.sendRequest(
      'textDocument/semanticTokens/full',
      { textDocument: { uri: client.uri(script1) } },
    );
    assert.ok(tokens.data.length > 0);
    assert.equal(tokens.data.length % 5, 0);
  });

  it('finds workspace symbols, including assets', async function () {
    const symbols: SymbolInformation[] = await client.connection.sendRequest(
      'workspace/symbol',
      { query: 'glofun' },
    );
    assert.equal(symbols[0]?.name, 'global_function');
    const assets: SymbolInformation[] = await client.connection.sendRequest(
      'workspace/symbol',
      { query: 'o_child1' },
    );
    assert.ok(assets.some((s) => s.name === 'o_child1'));
  });

  it('outlines documents', async function () {
    const symbols: DocumentSymbol[] = await client.connection.sendRequest(
      'textDocument/documentSymbol',
      { textDocument: { uri: client.uri(script1) } },
    );
    const names = symbols.map((s) => s.name);
    for (const name of [
      'GLOBAL_SCRIPT_VAR',
      'global_function',
      'GlobalConstructor',
      'AnotherConstructor',
    ]) {
      assert.ok(names.includes(name), `Outlines ${name}`);
    }
    const ctor = symbols.find((s) => s.name === 'GlobalConstructor')!;
    assert.equal(ctor.kind, SymbolKind.Constructor);
    assert.match(ctor.detail ?? '', /^function GlobalConstructor\(/);
    assert.deepEqual(
      ctor.children?.map((c) => [c.name, c.kind]),
      [
        ['name', SymbolKind.Field],
        ['description', SymbolKind.Field],
        ['SurpriseEnum', SymbolKind.Enum],
        ['something_static', SymbolKind.Method],
      ],
    );
    // The selection range is the name, within the whole declaration
    assert.deepEqual(ctor.selectionRange, {
      start: client.positionIn(script1Text, 'GlobalConstructor', 0, 0),
      end: client.positionIn(
        script1Text,
        'GlobalConstructor',
        0,
        'GlobalConstructor'.length,
      ),
    });
    assert.ok(ctor.range.end.line > ctor.selectionRange.end.line);
  });

  it('provides the call hierarchy', async function () {
    const items: CallHierarchyItem[] = await client.connection.sendRequest(
      'textDocument/prepareCallHierarchy',
      at('new GlobalConstructor', 0, 'new G'.length),
    );
    assert.equal(items.length, 1);
    const [ctor] = items;
    assert.equal(ctor.name, 'GlobalConstructor');
    assert.equal(ctor.kind, SymbolKind.Constructor);
    assert.equal(ctor.uri, client.uri(script1));

    const incoming: CallHierarchyIncomingCall[] =
      await client.connection.sendRequest('callHierarchy/incomingCalls', {
        item: ctor,
      });
    const callers = incoming.map((c) => c.from.name);
    assert.ok(callers.includes('Script1'), 'Called from the top level');
    assert.ok(callers.includes('AnotherConstructor'));
    const fromCtor = incoming.find(
      (c) => c.from.name === 'AnotherConstructor',
    )!;
    assert.equal(fromCtor.from.kind, SymbolKind.Function);
    assert.equal(fromCtor.fromRanges.length, 1);
    const range = fromCtor.fromRanges[0];
    const line = script1Text.split('\n')[range.start.line];
    assert.equal(
      line.slice(range.start.character, range.end.character),
      'GlobalConstructor',
    );

    const outgoing: CallHierarchyOutgoingCall[] =
      await client.connection.sendRequest('callHierarchy/outgoingCalls', {
        item: fromCtor.from,
      });
    assert.deepEqual(
      outgoing.map((c) => c.to.name),
      ['GlobalConstructor'],
    );
  });

  it('includes local variables of the active file only', async function () {
    const active = 'scripts/Generics/Generics.gml';
    const other = 'scripts/Withing/Withing.gml';
    await client.open(active, 'var zz_active_local = 1;');
    await client.open(other, 'var zz_other_local = 2;');
    const search = async () =>
      (
        (await client.connection.sendRequest('workspace/symbol', {
          query: 'zz_',
        })) as SymbolInformation[]
      ).map((s) => s.name);

    // No active editor: no locals
    assert.deepEqual(await search(), []);
    await client.connection.sendNotification(activeDocumentNotification, {
      uri: client.uri(active),
    });
    assert.deepEqual(await search(), ['zz_active_local']);
    await client.connection.sendNotification(activeDocumentNotification, {
      uri: null,
    });
    assert.deepEqual(await search(), []);
    for (const file of [active, other]) {
      await client.connection.sendNotification('textDocument/didClose', {
        textDocument: { uri: client.uri(file) },
      });
    }
  });

  it('formats documents, but not ones with syntax errors', async function () {
    const file = 'scripts/Futures/Futures.gml';
    await client.open(file, 'var a=1\nif(a){b=2}');
    const edits: TextEdit[] = await client.connection.sendRequest(
      'textDocument/formatting',
      {
        textDocument: { uri: client.uri(file) },
        options: { tabSize: 4, insertSpaces: false },
      },
    );
    assert.equal(edits.length, 1);
    assert.match(edits[0].newText, /var a = 1;/);

    await client.connection.sendNotification('textDocument/didChange', {
      textDocument: { uri: client.uri(file), version: 2 },
      contentChanges: [{ text: 'var a = (;' }],
    });
    const none: TextEdit[] = await client.connection.sendRequest(
      'textDocument/formatting',
      {
        textDocument: { uri: client.uri(file) },
        options: { tabSize: 4, insertSpaces: false },
      },
    );
    assert.deepEqual(none, []);
    await client.connection.sendNotification('textDocument/didClose', {
      textDocument: { uri: client.uri(file) },
    });
  });

  it('describes symbols for the client', async function () {
    const info: SymbolInfo | null = await client.connection.sendRequest(
      symbolInfoRequest,
      at('GlobalConstructor', 1),
    );
    assert.equal(info?.name, 'GlobalConstructor');
    assert.equal(info?.native, false);
    assert.equal(info?.constructs, 'Struct.GlobalConstructor');
    assert.equal(info?.returns, 'Struct.GlobalConstructor');

    const asset: SymbolInfo | null = await client.connection.sendRequest(
      symbolInfoRequest,
      at('o_parent'),
    );
    assert.equal(asset?.kind, 'asset');
    assert.equal(asset?.assetKind, 'objects');
  });

  it('finds functions by type', async function () {
    const project: FunctionInfo[] = await client.connection.sendRequest(
      findFunctionsRequest,
      { returns: 'Struct.Future' },
    );
    const ok = project.find((f) => f.name === 'future_ok');
    assert.ok(ok?.location?.uri.endsWith('Futures.gml'));
    assert.ok(project.every((f) => !f.native));

    const all: FunctionInfo[] = await client.connection.sendRequest(
      findFunctionsRequest,
      { takes: ['Asset.GMSprite'], includeNative: true },
    );
    const draw = all.find((f) => f.name === 'draw_sprite');
    assert.ok(draw?.native && !draw.location);
  });

  it("lists the project's global names", async function () {
    const names: string[] =
      await client.connection.sendRequest(globalNamesRequest);
    assert.ok(names.includes('global_function'));
    assert.ok(names.includes('o_parent'));
    assert.ok(!names.includes('show_debug_message'));
  });

  it('lists the dependencies found in code, including unsaved code', async function () {
    const requiredByRecovery = async () => {
      const dependencies: AssetDependency[] =
        await client.connection.sendRequest(codeDependenciesRequest);
      return dependencies
        .filter((d) => d.requiredBy.name === 'Recovery')
        .map((d) => d.requirement.name);
    };
    const file = 'scripts/Recovery/Recovery.gml';
    assert.ok(!(await requiredByRecovery()).includes('o_parent'));
    await client.open(file, 'var x = o_parent;');
    assert.ok((await requiredByRecovery()).includes('o_parent'));
    await client.connection.sendNotification('textDocument/didClose', {
      textDocument: { uri: client.uri(file) },
    });
    assert.ok(!(await requiredByRecovery()).includes('o_parent'));
  });

  it('provides code edits for renaming an asset', async function () {
    const edit: WorkspaceEdit = await client.connection.sendRequest(
      assetRenameEditsRequest,
      { name: 'o_parent', newName: 'o_renamed' },
    );
    const edits = Object.entries(edit.changes!);
    assert.ok(edits.length >= 1);
    assert.ok(
      edits.some(
        ([uri, e]) =>
          uri === client.uri(script1) && e[0].newText === 'o_renamed',
      ),
    );
  });

  it('refuses asset renames to names already in use', async function () {
    await assert.rejects(
      () =>
        client.connection.sendRequest(assetRenameEditsRequest, {
          name: 'o_parent',
          newName: 'o_child1',
        }),
      /already exists/,
    );
    await assert.rejects(
      () =>
        client.connection.sendRequest(assetRenameEditsRequest, {
          name: 'o_parent',
          newName: 'not valid',
        }),
      /not a valid name/,
    );
  });

  it('updates diagnostics as documents change', async function () {
    const file = 'scripts/Recovery/Recovery.gml';
    await client.open(file, 'var x = undeclared_thing_123;');
    await client.waitForDiagnostics(file, (p) =>
      p.diagnostics.some((d) =>
        String(d.message).includes('undeclared_thing_123'),
      ),
    );
    await client.connection.sendNotification('textDocument/didChange', {
      textDocument: { uri: client.uri(file), version: 2 },
      contentChanges: [{ text: 'var x = 1;' }],
    });
    await client.waitForDiagnostics(
      file,
      (p) =>
        !p.diagnostics.some((d) =>
          String(d.message).includes('undeclared_thing_123'),
        ),
    );
    await client.connection.sendNotification('textDocument/didClose', {
      textDocument: { uri: client.uri(file) },
    });
  });

  it('follows changes on disk', async function () {
    const file = 'scripts/Reactions/Reactions.gml';
    const absolute = path.join(client.dir, file);
    await fs.writeFile(absolute, 'function brand_new_function() {}\n');
    await client.connection.sendNotification(
      'workspace/didChangeWatchedFiles',
      { changes: [{ uri: client.uri(file), type: 2 }] },
    );
    // A new global function nothing calls
    await client.waitForDiagnostics(file, (p) =>
      p.diagnostics.some(
        (d) =>
          d.code === 'unused-function' &&
          String(d.message).includes('brand_new_function'),
      ),
    );
    const symbols: SymbolInformation[] = await client.connection.sendRequest(
      'workspace/symbol',
      { query: 'brand_new_function' },
    );
    assert.equal(symbols[0]?.name, 'brand_new_function');
  });

  it('applies settings', async function () {
    const file = 'scripts/Reactions/Reactions.gml';
    await client.connection.sendNotification(
      'workspace/didChangeConfiguration',
      { settings: { diagnostics: { suppressGroups: ['Scripts'] } } },
    );
    await client.waitForDiagnostics(file, (p) => p.diagnostics.length === 0);
    await client.connection.sendNotification(
      'workspace/didChangeConfiguration',
      { settings: { diagnostics: { missingDocs: 'warning' } } },
    );
    await client.waitForDiagnostics(file, (p) =>
      p.diagnostics.some((d) => d.code === 'missing-docs'),
    );
  });

  it("applies the project's settings from stitch.config.json", async function () {
    const file = 'scripts/Reactions/Reactions.gml';
    const configFile = path.join(client.dir, 'stitch.config.json');
    const original = await fs.readFile(configFile, 'utf8');
    const setConfig = async (diagnostics: object) => {
      await fs.writeFile(
        configFile,
        JSON.stringify({ ...JSON.parse(original), diagnostics }),
      );
      await client.connection.sendNotification(
        'workspace/didChangeWatchedFiles',
        { changes: [{ uri: client.uri('stitch.config.json'), type: 2 }] },
      );
    };
    const setSettings = (diagnostics: object) =>
      client.connection.sendNotification('workspace/didChangeConfiguration', {
        settings: { diagnostics },
      });
    const hasMissingDocs = (p: { diagnostics: { code?: unknown }[] }) =>
      p.diagnostics.some((d) => d.code === 'missing-docs');
    try {
      await setSettings({});
      await client.waitForDiagnostics(file, (p) => !hasMissingDocs(p));
      await setConfig({ missingDocs: 'warning' });
      await client.waitForDiagnostics(file, hasMissingDocs);
      // The editor's levels take precedence
      await setSettings({ missingDocs: 'off' });
      await client.waitForDiagnostics(file, (p) => !hasMissingDocs(p));
      await setConfig({ suppressGroups: ['Scripts'] });
      await client.waitForDiagnostics(file, (p) => p.diagnostics.length === 0);

      // Auto-declared globals change the analysis
      const other = 'objects/o_object/Step_0.gml';
      await client.open(other, 'var x = zz_from_extension;');
      const undeclared = (p: { diagnostics: { message: unknown }[] }) =>
        p.diagnostics.some((d) =>
          String(d.message).includes('zz_from_extension'),
        );
      await client.waitForDiagnostics(other, undeclared);
      await setConfig({ autoDeclaredGlobalsPrefixes: ['zz_'] });
      await client.waitForDiagnostics(other, (p) => !undeclared(p));
      await client.connection.sendNotification('textDocument/didClose', {
        textDocument: { uri: client.uri(other) },
      });
    } finally {
      await fs.writeFile(configFile, original);
      await client.connection.sendNotification(
        'workspace/didChangeWatchedFiles',
        { changes: [{ uri: client.uri('stitch.config.json'), type: 2 }] },
      );
    }
  });
});

describe('GmlLanguageServer, for clients without project support', function () {
  let client: TestClient;
  const specRequests: string[] = [];

  before(async function () {
    // No yypPath, and no file watching by the client
    client = await startClient({
      findProject: true,
      workspace: {},
      host: {
        findSpecs: (yypPath) => {
          specRequests.push(yypPath);
          return Promise.resolve([]);
        },
      },
    });
    await client.waitForStatus('ready');
  });

  after(async function () {
    client.connection.dispose();
    client.server.dispose();
    await fs.rm(client.dir, { recursive: true, force: true });
  });

  it('finds the project in the workspace folder', async function () {
    assert.deepEqual(specRequests, [path.join(client.dir, 'project.yyp')]);
    const symbols: SymbolInformation[] = await client.connection.sendRequest(
      'workspace/symbol',
      { query: 'Script1' },
    );
    assert.ok(symbols.length > 0);
  });

  it('watches the project files itself', async function () {
    const file = 'scripts/Reactions/Reactions.gml';
    await fs.writeFile(
      path.join(client.dir, file),
      'function watched_new_function() {}\n',
    );
    await client.waitForDiagnostics(file, (p) =>
      p.diagnostics.some((d) =>
        String(d.message).includes('watched_new_function'),
      ),
    );
  });
});
