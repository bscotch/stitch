# @bscotch/gml-language-server Changelog

## 2.1.0 (2026-12-08)

### Features

- Extension symbols flagged as "hidden" are no longer skipped entirely during code analysis. Instead they are processed just like any other symbol, but are flagged as "hidden" so that they aren't e.g. included in autocomplete lists. For projects with extensions making use of "hidden" symbols this will cut out a substantial amount of diagnostic noise!

## 2.0.1 (2026-12-07)

### Fixes

- Narrowed the list of wildcard-matched files watched by the LSP and VSCode. This prevents accidentally watching large numbers of unrelated files in cases where the user's other settings don't e.g. hide `.git` content from VSCode or when there are lots of other non-project files living within the game project.

## 2.0.0 (2026-12-07)

### Breaking Changes

- The language server now uses the project's merged Stitch config (the defaults, the user's config, and the project's shared and local config files) for everything it does. Settings sent by a client are Stitch config values that take precedence over the config files, so `GmlServerSettings` is now the same type as a Stitch config file's content, and lists like `diagnostics.suppressGroups` replace the ones in the config files instead of being combined with them. `effectiveDiagnostics`, `withProjectSettings`, `isDiagnosticLevel`, and the `DiagnosticLevel`, `FormatPreset` and `CompletionRanking` types are removed (use `@bscotch/stitch-config` instead), `sessionDiagnostics`, `isSuppressed`, `completions` and `workspaceSymbols` no longer take a settings argument, and the session option `autoDeclareGlobalsPrefixes` is replaced by `settings`.

## 1.4.0 (2026-12-07)

### Features

- Now supporting tracking the call hierarchy, which enables editor features like VSCode's "Outline", "Breadcrumbs", and "Show Call Hierarchy".

## 1.3.1 (2026-12-05)

### Fixes

- Resolved an issue with path separators causing a test failure on Windows.

## 1.3.0 (2026-12-05)

### Docs

- Updated docs to include new functionality.

### Features

- Projects can now share diagnostic settings in a `diagnostics` section of their stitch.config.json (`suppressGroups`, `autoDeclaredGlobalsPrefixes`, and the levels of the optional checks). They're used by the language server, Stitch for VSCode and `stitch check`, so everyone on a project (and CI) gets the same diagnostics. Levels set in VSCode or with `stitch check --rule` take precedence, folder and prefix lists are combined, and changes to the file apply right away.
- Improved handling of symbol and asset renaming.
- Autocomplete now uses configurable weights to rank entries by additional contest information: whether or not the type is expected (e.g. for a function argument), by scope (e.g. local vars take priority over globals), by proximity, and by recently edited. They all have default weights that might be tweaked in future updates, and can each be disabled by setting their weights to 0.
- The LSP can now find functions by the types they take and return (`stitch/findFunctions`), and lists completions whose type matches the expected argument first (e.g. sprites first in `draw_sprite()`).
- The LSP now supports having its own file-watcher so that it can be run on its own (e.g. it doesn't need VSCode telling it what file have changed), and supports the new `deprecated` diagnostic.

## 1.2.0 (2026-12-01)

### Features

- Batch-deletion of assets is now supported, with checking for broken references and confirmation options.

## 1.1.3 (2026-11-30)

### Fixes

- Autocomplete now includes resources (objects, sprites, rooms, etc.) again.

## 1.1.1 (2026-11-24)

### Fixes

- Removed the temporary 'private' flag on the language server package so it can now be published.

## 1.1.0 (2026-11-24)

### Features

- The gml-language-server package now has a stitch/globalNames request listing the project's global symbols and a runServer() helper for running it in its own process, and it no longer resets its settings when a client sends empty configuration changes.
- Added the (unpublished) @bscotch/gml-language-server package: a Language Server Protocol server for GameMaker projects, providing diagnostics, hover, completion (including doc-comment tags and types), signature help, navigation, references, rename, semantic tokens, workspace symbols and formatting, plus Stitch requests for symbol info and asset-rename code edits.

### Fixes

- Workspace symbol search in Stitch for VSCode again includes only the local variables of the file in the active editor, rather than those of every open document.