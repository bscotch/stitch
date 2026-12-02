import type { WebviewMessages } from '@local-vscode/shared';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vscode from 'vscode';

export interface WebviewHostOptions<View extends keyof WebviewMessages> {
  extensionUri: vscode.Uri;
  /** The name of the view's page in the `webviews` project */
  view: View;
  onMessage: (
    message: WebviewMessages[View]['toExtension'],
  ) => void | Promise<void>;
  /** Folders with files that the view can load, in addition to its own */
  resourceRoots?: vscode.Uri[];
  /** URLs of scripts on the web that the view can load */
  remoteScripts?: string[];
  /** URLs of stylesheets on the web that the view can load */
  remoteStyles?: string[];
}

/**
 * Shows a page from the `webviews` project in one of VSCode's webviews.
 *
 * Messages aren't kept for webviews that aren't loaded (yet, or because
 * they're hidden). Instead, respond to the `ready` message, which is
 * sent every time the page loads, with everything the page needs.
 */
export class WebviewHost<View extends keyof WebviewMessages>
  implements vscode.Disposable
{
  readonly webview: vscode.Webview;
  protected readonly listener: vscode.Disposable;

  constructor(webview: vscode.Webview, options: WebviewHostOptions<View>) {
    this.webview = webview;
    const root = vscode.Uri.joinPath(options.extensionUri, 'webviews', 'build');
    webview.options = {
      enableScripts: true,
      localResourceRoots: [root, ...(options.resourceRoots ?? [])],
    };
    // Before loading the page, so that its messages can't be missed
    this.listener = webview.onDidReceiveMessage(options.onMessage);
    webview.html = compileHtml(webview, root, options);
  }

  post(message: WebviewMessages[View]['toWebview']) {
    return this.webview.postMessage(message);
  }

  /** Stop listening, so that the webview can be used for another page */
  dispose() {
    this.listener.dispose();
  }
}

function compileHtml(
  webview: vscode.Webview,
  root: vscode.Uri,
  {
    view,
    remoteScripts = [],
    remoteStyles = [],
  }: Pick<
    WebviewHostOptions<keyof WebviewMessages>,
    'view' | 'remoteScripts' | 'remoteStyles'
  >,
) {
  // Not bundled into the extension, so that it always matches the other built files
  const html = fs.readFileSync(
    vscode.Uri.joinPath(root, `${view}.html`).fsPath,
    'utf8',
  );
  const nonce = crypto.randomBytes(16).toString('base64');
  const csp = [
    `default-src 'none'`,
    `base-uri ${webview.cspSource}`,
    // Scripts imported by a script with the nonce are also allowed
    ['script-src', `'nonce-${nonce}'`, ...remoteScripts].join(' '),
    ['style-src', webview.cspSource, `'unsafe-inline'`, ...remoteStyles].join(
      ' ',
    ),
    `img-src ${webview.cspSource} data: blob:`,
    `media-src ${webview.cspSource}`,
    // (For fetching local files, e.g. to show audio waveforms)
    `connect-src ${webview.cspSource}`,
    `font-src ${webview.cspSource}`,
  ].join('; ');
  return html
    .replace(/<(script|link) /g, (_, tag) => `<${tag} nonce="${nonce}" `)
    .replace(
      '<head>',
      () => `<head>
    <meta http-equiv="Content-Security-Policy" content="${csp}" />
    <base href="${webview.asWebviewUri(root)}/" />`,
    );
}
