/**
 * `stitch lsp`: run the GML language server, finding each project's
 * runtime specs.
 */
import { runServer } from '@bscotch/gml-language-server';
import type { Command } from '../command.ts';
import { findProjectSpecs } from '../context.ts';

export const lspCommand: Command = {
  name: 'lsp',
  summary: 'Run the GML language server (for editors and other LSP clients).',
  description: [
    'Talks to the client over stdio (the default), node-ipc or a socket. The',
    "project is the one in the client's workspace folder, unless the client",
    "gives a `yypPath`. Built-ins come from the project's installed runtime",
    'when the client gives no `specs`. See the @bscotch/gml-language-server',
    'README for the initialization options and settings.',
  ].join('\n'),
  options: {
    stdio: { type: 'boolean', description: 'Use stdio (the default).' },
    'node-ipc': { type: 'boolean', description: 'Use node-ipc.' },
    socket: {
      type: 'string',
      placeholder: '<port>',
      description: 'Use a socket on this port.',
    },
  },
  async run({ values }) {
    // (vscode-languageserver reads the transport from process.argv)
    if (
      !values['node-ipc'] &&
      !values.socket &&
      !process.argv.includes('--stdio')
    ) {
      process.argv.push('--stdio');
    }
    runServer({ findSpecs: (yypPath) => findProjectSpecs(yypPath) });
    // Keep running until the client disconnects
    await new Promise<never>(() => undefined);
  },
};
