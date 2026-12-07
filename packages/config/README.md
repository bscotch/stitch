# Stitch Config

[Stitch](https://github.com/bscotch/stitch) is a collection of tools for managing [GameMaker](https://gamemaker.io) projects, developed by [Butterscotch Shenanigans](https://www.bscotch.net/).

Stitch projects make use of some shared libraries and resources. This package provides schemas and utilities for Stitch's config files, which every Stitch tool (the CLI, the language server, Stitch for VSCode, etc.) uses, so that they all behave the same way.

## Config files

Settings are combined from these sources, with later ones taking precedence:

1. **Built-in defaults**, the same for every Stitch tool. They're part of the schema.
2. **The user config** (`~/.stitch/config.json`, or `config.json` in `$STITCH_CONFIG_DIR` if set): your own settings, for all projects.
3. **The project config** (`stitch.config.json`, alongside the project's `.yyp` file): settings shared by everyone working on the project. It should be tracked in the project's Git history.
4. **The local project config** (`stitch.config.local.json`, alongside the `.yyp` file): your own settings, for this project. It should be git-ignored.
5. **Overrides** from the tool being used, e.g. CLI flags or editor settings.

Objects are merged, while anything else (including lists) replaces what was set before.

All three files have the same schema, so any setting can go in any of them. A file that isn't valid JSON, or that doesn't match the schema, is left out as a whole and reported.

## Usage

### Programmatic

You can import the schemas from the main entrypoint:

```ts
import { stitchConfigSchema } from '@bscotch/stitch-config';
```

The main entrypoint also has functions for working with texture and audio group assignments:

```ts
import {
  findGroupAssignment, // Find the assignment that applies to a folder
  listGroupAssignments,
  locateGroupAssignment, // Find a folder's assignment in the text of a config file
  // Change the text of a config file, keeping the rest of it (and its formatting) as it is
  setGroupAssignmentInSource,
  renameGroupFolderInSource,
} from '@bscotch/stitch-config';
```

And a few GameMaker project-management functions from the 'projects' entrypoint:

```ts
import {
  findProjectConfigPath,
  ensureProjectConfig, // Initialize a config file
  loadProjectConfig,
  saveProjectConfig,
  applyGroupAssignments, // Apply texture group and audio group assignments from a config to its project
} from '@bscotch/stitch-config/project';
```

To get the config that applies to a project (or with no project, just the user's config):

```ts
import { loadStitchConfig } from '@bscotch/stitch-config';

const { config, issues } = await loadStitchConfig({
  projectDir: 'path/to/project', // The folder containing the .yyp file
  overrides: { format: { preset: 'standard' } },
});
config.format.preset; // 'standard'
config.diagnostics.deprecated; // 'hint', unless a config file sets it
```

If you already have the content of the config files (e.g. because you're watching them for changes), `resolveStitchConfig()` combines them in the same way without reading anything.

Every setting is defined once, in `stitchConfigSchema` (in `src/schema.ts`), with its type, description and default. `StitchConfigInput` is the type of a config file's content (everything optional), and `StitchConfig` is the type of the combined config (with defaults applied).

### CLI

If you install globally you can use the CLI via `stitch-config`. Otherwise you can call it in a local install with `npx stitch-config`.

- `stitch-config init <yypFile>`: Ensure a Stitch config file exists for the target project
- `stitch-config sync-groups <yypFile>`: The Stitch config allows specifying audio and texture group assignment rules. This command updates the sprites and sounds to follow those rules.
