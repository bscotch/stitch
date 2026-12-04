import { createConnection, ProposedFeatures } from 'vscode-languageserver/node';
import {
  startServer,
  type GmlLanguageServer,
  type GmlServerHost,
} from './server.ts';

export * from './protocol.ts';
export {
  diagnosticOptions,
  diagnostics as sessionDiagnostics,
  isDiagnosticLevel,
  isSuppressed,
  RenameError,
} from './features.ts';
export {
  renameAsset,
  renameSymbol,
  type RenameOptions,
  type RenameResult,
} from './refactor.ts';
export {
  GmlLanguageServer,
  startServer,
  type GmlServerHost,
} from './server.ts';
export { ProjectSession, type SessionOptions } from './session.ts';
export {
  effectiveDiagnostics,
  withProjectSettings,
  type DiagnosticsConfig,
  type DiagnosticsSettings,
} from './settings.ts';
export { pathToUri, uriToPath } from './uri.ts';

/**
 * Run the server in this process, talking to the client over the transport
 * given on the command line (`--stdio`, `--node-ipc` or `--socket=<port>`).
 */
export function runServer(host?: GmlServerHost): GmlLanguageServer {
  return startServer(createConnection(ProposedFeatures.all), host);
}
