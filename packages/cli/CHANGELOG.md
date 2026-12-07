# @bscotch/stitch Changelog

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