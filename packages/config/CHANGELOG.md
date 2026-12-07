# @bscotch/stitch-config Changelog

## 0.11.0 (2026-12-07)

### Features

- Stitch settings can now come from several config files, merged in order: the built-in defaults, your own `~/.stitch/config.json`, the project's `stitch.config.json`, and a personal `stitch.config.local.json` next to it (which you should gitignore!), with tool-specific overrides (like CLI flags or editor settings) on top. All Stitch tool settings are now available in the config.

### Fixes

- Changes to settings that override the Stitch config (like VSCode's `stitch.*` settings) now apply to a project right away, instead of only after its config files have been re-read.

## 0.10.0 (2026-12-04)

### Features

- Projects can now share diagnostic settings in a `diagnostics` section of their stitch.config.json (`suppressGroups`, `autoDeclaredGlobalsPrefixes`, and the levels of the optional checks). They're used by the language server, Stitch for VSCode and `stitch check`, so everyone on a project (and CI) gets the same diagnostics. Levels set in VSCode or with `stitch check --rule` take precedence, folder and prefix lists are combined, and changes to the file apply right away.

## 0.9.1 (2026-12-02)

### Fixes

- Resolved some remaining formatting issues with GameMaker project files. In particular, files were being formatted based on their current format rather than on the YYP version, so outdated formats were not being updated by Stitch.

## 0.9.0 (2026-12-01)

### Features

- The runner panel now auto-links everything that can be matched up with an asset or global symbol, so that you can easily get from a log to a relevant part of the code.

## 0.8.0 (2026-12-01)

### Features

- Added a function to find a where in the Stitch config a group assignment sites (by index position) so that an editor can send a user to that part of the file.
- Added functions to stitch-config for finding the texture or audio group assigned to a folder, and for changing assignments without affecting the rest of the config file.

### Fixes

- The stitch-config `sync-groups` command no longer crashes when a project has no sprites or sounds, or when given a relative path. It also reports files it couldn't update, ignores case and extra slashes in folder paths, and no longer adds groups whose names differ from existing ones only by case.

## 0.7.2 (2026-11-25)

### Fixes

- Made it so that "$schema" is no longer a required field for Stitch config files. (This was an incidental regression caused by the upgrade to Zod4)

## 0.7.0 (2026-01-09)

### Features

- Sprite-related features now work on Linux and MacOS

## 0.6.0 (2026-01-07)

### Features

- Updated all dependencies.

## 0.5.0 (2025-08-08)

### Features

- Added functions for loading/saving/init-ing config files, and for syncing audio and texture group assignments with the config

### Fixes

- Updated JSON Schema for Stitch Configs

## 0.4.1 (2025-08-07)

### Fixes

- Resolved issue caused by regression in Zod4, causing configs to error out if they have the key "constructor" in them.
- Bumped config's dependencies and replaced external zod-to-json-schema with native one in Zod4

## 0.4.0 (2024-03-07)

### Features

- Added support for styling runner logs

## 0.3.0 (2024-02-23)

### Features

- Added helper functions for checking asset name validity

## 0.2.0 (2024-02-22)

### Features

- Added the Stitch config schema URL and ID
- Added a new package for the stitch config file, to make it easier to manage