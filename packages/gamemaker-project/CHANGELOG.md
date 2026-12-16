# @bscotch/gamemaker-project Changelog

## 1.6.0 (2026-12-16)

### Features

- Added a `ProjectState.suggestFolders` method to check if a folder path is already a match to an existing one within a root folder, and if so suggests the existing folder, since this is a common kind of mistake.
- A `GameMakerProject` now has a `setSpriteOrigin` method for setting a sprite's origin to a GameMaker preset or a custom coordinate.
- Added support for including creation code when adding an instance to a room.

### Fixes

- Changed the "CleanUp" event name to "Clean Up" to better match all other event names, and added some fuzziness when looking up an event by name so that they're less sensitive to capitalization, spaces, and punctuation. This makes it easier to use programmatically or via the CLI without having to know *exactly* how to format an event name.

## 1.5.0 (2026-12-07)

### Features

- Stitch settings can now come from several config files, merged in order: the built-in defaults, your own `~/.stitch/config.json`, the project's `stitch.config.json`, and a personal `stitch.config.local.json` next to it (which you should gitignore!), with tool-specific overrides (like CLI flags or editor settings) on top. All Stitch tool settings are now available in the config.

### Fixes

- Changes to settings that override the Stitch config (like VSCode's `stitch.*` settings) now apply to a project right away, instead of only after its config files have been re-read.

## 1.4.0 (2026-12-05)

### Docs

- Updated docs to include new functionality.

### Features

- The `stitch` CLI can now create sprites from PNGs (`stitch create sprite <path> --from <png>`), sounds from audio files (`stitch create sound`), rooms (`stitch create room`) and shaders (`stitch create shader`). When a new sprite or sound's name breaks the project's naming rules, the error now says which rules (from stitch.config.json).
- Improved handling of symbol and asset renaming.
- Added methods for finding GameMaker project (.yyp) files given some path, allowing looking in either direction (upstream or downstream). Useful for tools that need to *discover* project locations.

## 1.3.1 (2026-12-02)

### Fixes

- Resolved some remaining formatting issues with GameMaker project files. In particular, files were being formatted based on their current format rather than on the YYP version, so outdated formats were not being updated by Stitch.

## 1.3.0 (2026-12-01)

### Features

- Batch-deletion of assets is now supported, with checking for broken references and confirmation options.
- Added methods for handling group assignments.

## 1.2.0 (2026-12-01)

### Features

- Added a method for listing a project's Audio & Sprite Groups and what assets are assigned to them.
- Added functions to gamemaker-project for finding sprites and sounds that aren't in the texture or audio group assigned by the Stitch config, for moving them into those groups, and for changing the config's assignments.
- New sprites and sounds (including duplicated and imported ones) are put in the texture or audio group assigned to their folder by the Stitch config.

### Fixes

- When a folder is renamed or moved, the texture and audio group assignments for it in the Stitch config now follow it.

## 1.1.0 (2026-11-24)

### Features

- The gamemaker-project package can now tell real projects apart from prefabs and nested .yyp files found by a search (classifyYypPaths), and gml-analysis can list the dependencies between a project's assets found in its code (listCodeDependencies), for importing assets between projects.
- The gamemaker-project package can now adopt an asset whose files were written by another tool (adoptAsset), and its updateYy method for changing an asset's yy data in a transaction is now public.
- Added the (unpublished) @bscotch/gamemaker-project package for reading and safely changing GameMaker project files. Disk is treated as the source of truth, changes run as serialized transactions that never overwrite external edits, and external changes (including git pulls) are detected and reported as events.