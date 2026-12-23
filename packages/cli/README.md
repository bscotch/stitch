# Stitch CLI (`@bscotch/stitch`)

Command-line tools for GameMaker projects and GML (GameMaker Language) code:

- Look up GameMaker's built-in functions, variables and constants, matching your project's runtime.
- Check a project's GML for problems (the same ones the [Stitch VSCode extension](https://marketplace.visualstudio.com/items?itemName=bscotch.bscotch-stitch-vscode) shows), e.g. in build scripts or continuous integration servers.
- Format GML files.
- Describe a project's functions, constructors and objects (including objects' events and inherited variables).
- Create scripts, objects, object events, sprites (from PNGs), sounds (from audio files), rooms and shaders safely, without editing `.yy`/`.yyp` files by hand.
- Rename assets, functions, macros, enums, variables and more, along with every reference to them in code and in `.yy` files.
- Delete assets (after checking what uses them, including in code), move assets, and manage asset-tree folders.
- Run the GML language server for any LSP-capable editor.

```sh
# Install globally to use it anywhere
npm install --global @bscotch/stitch
stitch --help
```

Requires Node.js 22 or later.

> [!NOTE]
> Versions 11 and earlier of `@bscotch/stitch` were a different, long-unmaintained tool for managing GameMaker projects. Version 12 is a complete replacement with different commands.

## Choosing the project

By default the CLI tries to find the most sensible GameMaker project based on your working directory, but you can specify it with `--project <path>` (`-p`), setting the path to a `.yyp` file or a folder containing one (recursive).

## Built-ins and runtimes

Built-in functions come from the `GmlSpec.xml` files of a game project's GameMaker runtime, so they match what that runtime supports. Stitch makes a best-guess for which runtime is the correct one for your project based on its last-used IDE version (which you can override via the `runtimeVersion` field in its `stitch.config.json`).

If the runtime isn't installed, no project is found, or the official spec can't be found for any other reason, the spec bundled with Stitch is used instead. To use other specs, pass `--spec <file>` (repeatable), or set the `STITCH_GML_SPEC_PATHS` environment variable. It takes a list of spec files, runtime folders or folders of runtimes, separated like `PATH`.

## Commands

Run `stitch <command> --help` for each command's options. Most commands take `--json` for machine-readable output.

### Built-in reference

```sh
# Search the docs for both "sort" and "array" (every word must appear in the found name or description)
stitch docs search sort array
# Search using a wildcard
stitch docs search "string_*"
# Constrain search to a particular kind of symbol
stitch docs search --kind constant blend mode
# Functions by the types they take or return (words are then optional)
stitch docs search --takes Array
stitch docs search --returns Asset.GMSprite
# Show docs for a collection of exact symbols
stitch docs show array_sort instance_create_layer
# Create a folder of Markdown files describing each built-in symbol
stitch docs export docs/gml-reference
```

Deprecated built-ins are left out of searches unless you pass `--deprecated`.

Types given to `--takes` and `--returns` (in `docs search` and `functions`) match any parameter or return type that mentions them. `Array` matches `Array<Real>`; `Asset` and `Asset.*` match `Asset.GMSprite`; `Asset.GMSprite` also matches `Array<Asset.GMSprite>`. Untyped parameters never match.

### Checking and formatting

A `check` runs diagnostics on a GameMaker project, identifying potential errors as well as more minor concerns.

```sh
# Check the whole project
stitch check
# Check specific assets, and asset-tree groups (including their subgroups)
# (the whole project is still analyzed, we just get relevant things back)
stitch check o_player Gameplay/Inventory
stitch check --min-severity warning --rule deprecated=warning --max-warnings 0
# Only the problems that are new since a git commit (here: uncommitted ones)
stitch check --since HEAD
# What one commit changed (ignoring what's on disk)
stitch check --since abc123~1 --until abc123
# Format every GML file in the project
stitch format
# Same targets as `check`, plus any .gml file
stitch format --check o_player Gameplay
```

`check` takes asset names, asset-tree groups (which include everything in their subgroups) and paths to GML files. It prints problems as `file:line:column severity code: message`. It exits with 1 if there are errors (or more warnings than `--max-warnings`). Optional checks are turned on or set with `--rule <code>=<level>`, for `deprecated`, `argument-type`, `missing-docs`, `mixed-operators` and `argument-evaluation-order`. Settings in the `diagnostics` section of the project's `stitch.config.json` (the same ones the [language server](https://www.npmjs.com/package/@bscotch/gml-language-server) and Stitch for VSCode use) apply too: `--rule` overrides its levels, and `--suppress-group` and `--auto-declared-prefix` add to its lists.

`check --since <ref>` reports only the problems that are new since a git commit (a branch, tag, hash, `HEAD~1`, ...), letting you narrow it to only things that have changed since you _made_ a change. The exit code, `--min-severity` and `--max-warnings` then only consider those. By default it compares that commit with what's currently on disk (including your uncommitted changes), but you can optionally specify another commit via `--until <ref>` to compare with that instead of current. There are some useful things to know about how this is approached:

- Your _current_ Stitch Config is always used. So even if you're looking at diagnostics between two old commits your current config is what will be applied. This lets you decide what diagnostics you care about _now_ and prevents surprises caused by your other commits having different configs.
- Commits are checked out as sparsely as possible (just code files) and into your system's temp folders, so they won't create any problems with what you're currently doing and will get cleaned up.

### Inspecting and changing a project

```sh
# Get everything making up an object called `o_player`:
# Parents, children, events and their files, variables (including inherited)
stitch symbol o_player
# Get a function's signatures, docs, location of its # definition, reference counts
stitch symbol Inventory array_push
# Where something is used, as file:line:column with the line of code
# (members are given as Owner.member)
stitch symbol scr_damage o_player.hp Direction.up --refs
# The project's functions and constructors (and built-ins) by type
stitch functions --takes Asset.GMSprite
stitch functions "inventory_*" --project-only  # ... or by name
stitch assets --kind objects
# Object event labels and file names
stitch events

# Create a Script called `Inventory` within the `Systems` group
stitch create script Systems/Inventory
stitch create object Enemies/o_bat --parent o_enemy --event Step --event "Draw GUI"
stitch create sprite Enemies/sp_bat --from art/bat.png
stitch create sound Audio/sfx_jump --from audio/jump.wav
stitch create room Levels/rm_level_2 --instance o_level_controller
stitch create shader Shaders/sh_outline
stitch object add-event o_bat "Alarm 0" Collision_o_wall
stitch object set-parent o_bat o_enemy
stitch object set-sprite o_bat sp_bat
stitch object remove-event o_bat "Alarm 0"
stitch room add-instance rm_level_2 o_bat --layer Enemies --x 320 --y 128
stitch sprite set-origin sp_bat --preset bottom-center  # ... or a position: sp_bat 16 45
stitch sprite bounds sp_bat  # Where the opaque pixels are, per frame
```

`symbol --refs` lists every reference, including JSDoc mentions and `self`/`other` keywords, as `file:line:column` (1-based) followed by the line of code. The declaration, assignments and keywords are marked. With `--json`, each report gets a `refs` array of `{file, line, column, text, declaration?, write?, keyword?}`.

Commands that create assets print the paths of the files they create (for scripts and objects, their GML files). New sprites and sounds must follow the naming rules in the project's `stitch.config.json`, if it has any. Asset paths are the asset-tree folder followed by the name. Missing folders are created.

### Deleting and moving

```sh
# What uses these assets (in code, as a parent, in rooms, ...)?
stitch delete o_old_enemy sp_old_enemy --dry-run
# Delete them: refused if anything still uses them, unless --force is given
stitch delete o_old_enemy sp_old_enemy
# Delete an asset-tree folder, with its subfolders and all of their assets
stitch delete --folder Prototypes/Unused
# Move assets to a folder (created if needed)
stitch move o_bat o_rat Enemies/Small
stitch folder create Gameplay/Enemies
# Rename or move a folder, with everything in it
stitch folder rename Enemies Gameplay/Enemies
stitch folder delete Old/Empty  # (only if it has no assets)
```

`delete` lists what uses the assets being deleted, with `file:line` for code. With `--force`, references in `.yy` files are cleaned up where that's safe (objects lose a deleted parent or sprite, rooms lose instances of a deleted object), and the code that still refers to the deleted assets is listed for you to fix.

### Renaming

```sh
# Assets: their files, references in other assets, and code that uses them
stitch rename o_enemy o_foe
# Functions, constructors, macros, enums and global variables
stitch rename take_damage apply_damage
# Members: enum members, instance variables (including inherited ones),
# and the members of structs made by a constructor
stitch rename Direction.up north
stitch rename o_player.hp health
# Anything else (local variables, parameters, ...): the symbol used in a
# file, optionally on a given line (and column)
stitch rename i index --in scripts/Inventory/Inventory.gml:42
# See what would change, without changing anything
stitch rename o_enemy o_foe --dry-run
```

`rename` prints each changed reference as `file:line:column`. It changes everything or nothing: if the new name is invalid or already used, or if the code changed since it was analyzed, nothing is changed. When a name is ambiguous in a file, `--in` lists the symbols it could mean, so you can add a line number. Built-ins, and variables defined in GameMaker's object editor, can't be renamed.

> [!TIP]
> The GameMaker IDE notices changes made outside it but sometimes gets wonky when there are a LOT of them: close the project in the IDE first if you're making lots of changes with the CLI.

### Building and running

```sh
# Compile, printing any compile errors as file:line: message
stitch build
stitch build --compiler yyc --config Release
# Build and run the game, printing its output, until it exits (or Ctrl-C)
stitch run
# Run it for 30 seconds (counted from when the game starts), then stop it
stitch run --timeout 30
# Only the summary, as JSON
stitch run --timeout 20 --quiet --json
```

These use GameMaker's "Igor" runtime, using the version that best matches the project unless overridden with `--runtime <version>`. The runtime must be installed already: GameMaker installs it when it starts, so open the project in GameMaker once if the runtime isn't installed yet. Note that building for some targets requires authentication with a GameMaker account that has access to those targets; you'll also need to open up the GameMaker IDE to sign in once for those targets to work.

Igor is inconsistent in how it numbers lines when reporting errors and in its exit codes across platforms. Stitch CLI tries to normalize these:

- Stitch checks the project and overrides GameMaker's reported line number if it's incorrect
- Stitch reads the error message when the game exits, mapping the message onto an overall fail/success state so that differences in exit codes don't matter

`run` prints the game's output as it runs (`--verbose` prints all of Igor's output, and `--quiet` none).

⚠ On macOS, Igor starts the game with `open`, so its output and runtime errors don't reach Stitch.

#### Running a script before each build

Need to generate files or data first? Put a script named `pre_project_step.sh` (macOS/Linux) and/or `pre_project_step.bat` (Windows) next to your `.yyp`. It runs from the project folder before GameMaker loads the project, so its changes to code and assets are included in that same build. To cancel, exit with a non-zero code: Stitch reports the failure and the script's output. GameMaker itself runs these scripts, so they also run when you use its IDE.

For example, to run a Node script on every platform:

```sh
# pre_project_step.sh
node scripts/prebuild.js
```

```bat
:: pre_project_step.bat
@node scripts\prebuild.js
```

### Language server

```sh
stitch lsp
```

This runs [`@bscotch/gml-language-server`](https://www.npmjs.com/package/@bscotch/gml-language-server) over stdio. Clients don't need to pass any initialization options: the server finds the project from the workspace folder and the built-ins from the project's runtime. It watches the project's files itself if the client doesn't.

## Bundling the CLI in another tool

A tool that ships its own copy of the CLI can run it under another name, so that a global `stitch` install doesn't take precedence. Set the `STITCH_CLI_NAME` environment variable to that name, and the CLI's help, examples, and hints (and the files `docs export` writes) will use it in place of `stitch`. For example, a `stitch-plugin` wrapper script:

```sh
#!/bin/sh
STITCH_CLI_NAME=stitch-plugin exec node "/path/to/node_modules/@bscotch/stitch/dist/cli.js" "$@"
```

## API

The functions behind the commands are exported too: `checkProject()`, `loadSpecs()`, `renderReference()`, and more. The built-in reference itself (`referenceEntries()`, `searchReference()`, ...) comes from [`@bscotch/gml-parser`](https://www.npmjs.com/package/@bscotch/gml-parser).
