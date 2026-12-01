/** A name from a log (of something global, or a frame of a stack trace) */
export interface LogReference {
  /** The GameMaker kind (e.g. `Object`), for stack frames */
  kind?: string;
  /** The name of the thing, joined to other names by `_` (depending on the kind) */
  name: string;
  /** Whether this is a script asset, rather than one of its functions */
  isScriptAsset: boolean;
}

/**
 * Parse something that was linked in a log: an identifier, or the name of compiled code:
 *
 * - `gml_Object_<object>_<event>`
 * - `gml_Script_<function>`, for global functions
 * - `gml_GlobalScript_<script>`, for code outside of a script's functions
 * - `gml_Script_<inner>@<...>@<container>`, for functions inside of others. The last one is
 *   where the code is: either the name of a script asset, or e.g. `gml_Object_<object>_<event>`.
 *   (`inner` can be `anon@<offset>`)
 * - `gml_Script_anon_<container>_<offset>_<container>`, as above for older GameMaker versions
 * - `gml_Room_<room>_Create`, and the like
 */
export function parseLogReference(text: string): LogReference {
  if (!text.startsWith('gml_')) return { name: text, isScriptAsset: false };
  const container = text.slice(text.lastIndexOf('@') + 1);
  const frame = container
    .slice(Math.max(0, container.lastIndexOf('gml_')))
    .match(/^gml_([A-Za-z]+)_(.+)$/);
  const kind = frame?.[1];
  return {
    kind: kind ?? 'Script',
    name: frame?.[2] ?? container,
    isScriptAsset: !frame || kind === 'GlobalScript',
  };
}

/**
 * Get the ways to split a name into an asset's name and whatever follows it,
 * starting with the longest name.
 */
export function* splitAssetName(
  name: string,
): Generator<[asset: string, rest: string]> {
  yield [name, ''];
  for (let i = name.lastIndexOf('_'); i > 0; i = name.lastIndexOf('_', i - 1)) {
    yield [name.slice(0, i), name.slice(i + 1)];
  }
}
