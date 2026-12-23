# @bscotch/stitch Changelog

## 12.7.0 (2026-12-23)

### Features

- Stitch now logs details from Igor hooks when they error out.

## 12.6.0 (2026-12-16)

### Features

- When creating assets via the CLI, if the folder path looks like it accidentally left out an existing root folder the command now errors unless explicitly told to create the new path (this prevents a common mistake of creating new root folders).
- The CLI now supports `stitch sprite bounds` to get the bounding box for non-transparent parts of sprites, and  a `stitch sprite set-origin` command to set a sprite's origin to either a GameMaker preset or to a specific coordinate.
- The CLI now supports adding object instances to rooms.

### Fixes

- Changed the "CleanUp" event name to "Clean Up" to better match all other event names, and added some fuzziness when looking up an event by name so that they're less sensitive to capitalization, spaces, and punctuation. This makes it easier to use programmatically or via the CLI without having to know *exactly* how to format an event name.
- Renaming a Script now also renames its function/constructor that has the exact same name, if it has one.

## 12.5.0 (2026-12-08)

### Features

- The `stitch check` CLI command now supports providing a `--since <rev>` option to limit to diagnostics that are *new* since that commit. This lets you focus on diagnostics related to recent changes you've made. You can also optionally specify an `--until <rev>` option to look for new diagnostics between two commits.

## 12.4.0 (2026-12-08)

### Features

- The Stitch CLI now allows you to override its name via the `STITCH_CLI_NAME` environment variable, so that its help content and exports will use that name instead of `stitch`. This would allow you to have multiple versions of Stitch with different aliases or bundle Stitch CLI with other tools without worrying about a global install clashing with it.

## 12.3.1 (2026-12-07)

### Fixes

- The Stitch CLI was only reporting any config options that were being overridden, rather than the final config it used.

## 12.3.0 (2026-12-07)

### Features

- The Stitch CLI and Stitch for VSCode now use the merged Stitch config (the defaults, your `~/.stitch/config.json`, and the project's `stitch.config.json` and `stitch.config.local.json`), so settings that used to exist only in VSCode can be set once and shared by every tool. In the CLI, `stitch format` now follows `format.preset`, and `stitch run` and `stitch build` follow `run.compiler`, `run.config` and the `launcher` settings. In VSCode, a `stitch.*` setting you have explicitly set takes precedence over the config files, and one left at its default lets the config files apply. Because of that, the `stitch.diagnostics.suppressGroups` and `stitch.diagnostics.autoDeclaredGlobalsPatterns` settings now replace the lists in the config files instead of being combined with them.

## 12.2.0 (2026-12-07)

### Features

- The CLI now has the `stitch run` command, using the Stitch Launcher to run a game project through the proper Igor version and parsing the logs it produces.
- Symbol references can now be listed from the CLI via `stitch symbol --refs`. Previously `stitch symbol` only listed reference counts; with `--refs` you can opt into getting all file, line, and column numbers for every reference.

## 12.1.0 (2026-12-04)

### Features

- Projects can now share diagnostic settings in a `diagnostics` section of their stitch.config.json (`suppressGroups`, `autoDeclaredGlobalsPrefixes`, and the levels of the optional checks). They're used by the language server, Stitch for VSCode and `stitch check`, so everyone on a project (and CI) gets the same diagnostics. Levels set in VSCode or with `stitch check --rule` take precedence, folder and prefix lists are combined, and changes to the file apply right away.
- The `stitch` CLI can now create sprites from PNGs (`stitch create sprite <path> --from <png>`), sounds from audio files (`stitch create sound`), rooms (`stitch create room`) and shaders (`stitch create shader`). When a new sprite or sound's name breaks the project's naming rules, the error now says which rules (from stitch.config.json).
- The `stitch` CLI can now delete assets (`stitch delete`, which first lists what uses them, including `file:line` for code, and refuses unless `--force` is given; `--dry-run` only lists), move assets (`stitch move`), manage asset-tree folders (`stitch folder create|rename|delete`), and change objects' sprites and events (`stitch object set-sprite`, `stitch object remove-event`).
- Improved handling of symbol and asset renaming.
- A new `stitch` CLI (`@bscotch/stitch`) to replace the old, deprecated one! Exposes a lot more functionality than the old CLI, including search for built-in and project symbols and functions, formatting, checking for issues, creating new resources, and running a GML Language Server (LSP).