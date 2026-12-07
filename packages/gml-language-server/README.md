# @bscotch/gml-language-server

A [Language Server Protocol](https://microsoft.github.io/language-server-protocol/) server for GML (GameMaker Language). It provides editor features for a GameMaker project, built on [`@bscotch/gml-parser`](https://www.npmjs.com/package/@bscotch/gml-parser), [`@bscotch/gml-formatter`](https://www.npmjs.com/package/@bscotch/gml-formatter) and [`@bscotch/gamemaker-project`](https://www.npmjs.com/package/@bscotch/gamemaker-project), and used by

## Usage

Run it as a separate process:

```sh
gml-language-server --stdio
```

Or start it on any connection:

```ts
import { startServer } from '@bscotch/gml-language-server';
import { createConnection, ProposedFeatures } from 'vscode-languageserver/node';

startServer(createConnection(ProposedFeatures.all));
```

All `initializationOptions` are optional:

```json
{
  "yypPath": "/path/to/project/project.yyp",
  "specs": ["/path/to/runtime/GmlSpec.xml"],
  "watchFiles": true,
  "settings": { "format": { "preset": "bscotch" } }
}
```

- `yypPath` is the project to load. Without it, the server loads the project that the workspace folder is in, or else the only project inside the workspace folder. (It fails if there are several to choose from.)
- `specs` lists the `GmlSpec.xml` files that define GameMaker's built-in functions and constants. Usually these come from the project's runtime. Without them, the server asks its host (see `GmlServerHost`) to find them, and otherwise uses the spec bundled with `@bscotch/gml-parser` (which might not match your project!).
- `watchFiles` makes the server watch the project's files itself. By default it only does this if the client doesn't advertise support for `workspace/didChangeWatchedFiles`. Clients that edit files without telling the server (like command-line tools or custom scripts) need this.

`settings` are [Stitch config](../config) values (`GmlServerSettings` is the same type as a Stitch config file's content). They can be changed on a running server with `workspace/didChangeConfiguration`, sending the same kind of object as `settings`.

The server uses the project's Stitch config: the defaults, the user's `~/.stitch/config.json`, and the project's `stitch.config.json` and `stitch.config.local.json`. So a project can set its own diagnostic settings, in the `diagnostics` section of its `stitch.config.json`, so that everyone working on it (and every tool, like `stitch check` in CI) gets the same diagnostics:

```json
{
  "diagnostics": {
    "suppressGroups": ["Libraries/Vendor"],
    "autoDeclaredGlobalsPrefixes": ["GMLive_"],
    "deprecated": "warning"
  }
}
```

The client's `settings` take precedence over all of the config files, and lists (`suppressGroups`, `autoDeclaredGlobalsPrefixes`) replace the ones in the files. So clients should only send what a user has actually set. The server follows changes to the project's config files like other project files.

## Features

- **Diagnostics** for every GML file in the project, kept up to date as files change. They include project-wide ones like unused functions. The optional checks (`missingDocs`, `mixedOperators`, `argumentEvaluationOrder`) and the severities of `argumentTypes` and `deprecated` (uses of deprecated functions, tagged so editors can strike them through) are set in the settings. So are asset-tree folders whose files get no diagnostics (`suppressGroups`).
- **Hover:** signatures, types, descriptions, struct and enum members, and frame previews for sprites.
- **Completion:**
  - symbols in scope, and members after a `.`;
  - new members inside a struct literal;
  - doc-comment tags after `@`, and type names inside `{}`;
  - completions that match what's typed equally well are ordered by a weighted score (`completion.ranking`). Each signal has a weight, and a weight of 0 turns it off:
    - `expectedType` (4): in a call's arguments, symbols whose type matches the parameter's;
    - `scope` (2): locals and parameters, then instance variables, then project globals, then built-ins;
    - `nearby` (2): symbols declared or used within the `nearbyLines` (15) lines above the cursor, more for closer lines;
    - `sameFile` (1): symbols declared in the same file, such as the same Script;
    - `recentEdit` (1): symbols declared in other files edited in the last `recentEditMinutes` (10) minutes.
- **Signature help.**
- **Go to definition and type definition.**
  - `event_inherited()` goes to the same event in the nearest ancestor that has it.
  - Assets go to their main file (an object's Create event, a shader's fragment shader, a sound's audio file, ...).
- **References and rename.** Built-ins, assets and variables defined in the object editor can't be renamed; the error says why. (Rename assets with `stitch/assetRenameEdits`, or with `renameAsset()` from this package, which also renames their files.)
- **Document symbols (outline):** functions, constructors (with their members), methods, enums, macros, `static` and `globalvar` variables, the instance, struct and global variables a file declares, and `#region`s. Local variables are left out, except those holding functions.
- **Call hierarchy:** incoming and outgoing calls for functions, constructors and methods. The top-level code of a script, object event or creation code is a caller too. Only calls whose function is known are included: calls to built-ins and to values of unknown type are not.
- **Semantic tokens and workspace symbols.** Workspace symbols include assets, and the local variables of the file in the active editor (which the client reports with `stitch/activeDocument`).
- **Formatting** with `@bscotch/gml-formatter` (the `bscotch` preset by default, or `standard`). Files with syntax errors are left alone.

### Stitch messages

| Message                   | Direction       | Purpose                                                                                                                                                               |
| ------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stitch/status`           | server → client | Loading progress: `loading`, `ready` (with file count and time), or `error`.                                                                                          |
| `stitch/symbolInfo`       | client → server | Describe the symbol at a position (its kind, whether it's built-in, its asset kind and type). Clients use this for commands like "copy type" or "edit sprite".        |
| `stitch/activeDocument`   | client → server | Which document is in the active editor (`uri: null` for none). Only its local variables are included in workspace symbols.                                            |
| `stitch/globalNames`      | client → server | The names of the project's global symbols (not built-ins).                                                                                                            |
| `stitch/findFunctions`    | client → server | Global functions and constructors (optionally built-ins too) whose parameter or return types match type patterns, with signatures, summaries and locations.           |
| `stitch/codeDependencies` | client → server | The dependencies between the project's assets found in its code (including unsaved changes), or `null` if the project isn't loaded.                                   |
| `stitch/assetRenameEdits` | client → server | The code edits that rename every reference to an asset, as a `WorkspaceEdit`. The client renames the asset's files itself. Fails if the new name is invalid or taken. |

## Design

- **The server never writes to the project.** It keeps a read-only `GameMakerProject` that follows file changes. Clients forward their file watcher's events with `workspace/didChangeWatchedFiles`. Changing the project (creating, renaming or deleting assets, and so on) is the client's job. That prevents multiple servers from clobbering each other's outputs.
- **Open documents override disk.** An open document's text is analyzed instead of its file. When it closes, the file on disk is used again.
- **Requests see up-to-date results.** Edits are re-analyzed shortly after they happen, and any request on a file with pending edits brings the analysis up to date first. Diagnostics for changed and open files are published right away, and every other file's diagnostics are re-checked once edits settle. Only diagnostics that actually changed are sent.

## Using it as a library

The server's parts can be used without a connection, e.g. by command-line tools (the `stitch` CLI uses them this way):

- `ProjectSession.open(yypPath, options)` loads a project and analyzes its code, giving its `project`, `analyzer` and `queries`.
- `sessionDiagnostics(session, fileId)` gives a file's diagnostics, the same ones the server publishes. They follow the project's Stitch config, along with any `settings` the session was opened with.
- `renameAsset(session, name, newName)` and `renameSymbol(session, symbol, newName)` rename an asset or a symbol and every reference to it, writing the changes to disk all at once (or not at all). Unlike the server, these change the project, so they're for clients without an editor to apply edits for them. Both take `{ dryRun: true }` to only list the edits.

## Testing

```sh
pnpm test
```

`src/server.test.ts` starts the server in-process and talks to it over a JSON-RPC connection, using a copy of `../parser/samples/project`.
