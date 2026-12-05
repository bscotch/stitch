import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * A `file:` URI for a path, in the form VS Code uses (a lower-case drive
 * letter with an encoded colon on Windows), so that URIs sent to the client
 * match the ones it sends.
 */
export function pathToUri(file: string): string {
  const href = pathToFileURL(file).href;
  return href.replace(
    /^file:\/\/\/([A-Za-z]):/,
    (_, drive: string) => `file:///${drive.toLowerCase()}%3A`,
  );
}

/**
 * The path for a `file:` URI, or undefined for other schemes. On Windows the
 * drive letter is upper-cased (VS Code sends it lower-case), to match the
 * paths Node gives (e.g. from `path.resolve` and `process.cwd`).
 */
export function uriToPath(uri: string): string | undefined {
  if (!uri.startsWith('file:')) return undefined;
  try {
    return fileURLToPath(uri).replace(
      /^([a-z]):(?=[\\/])/,
      (_, drive: string) => `${drive.toUpperCase()}:`,
    );
  } catch {
    return undefined;
  }
}
