/**
 * The schema for every Stitch setting. Config files, the resolved config and
 * the JSON Schema are all this one Zod schema: `z.input` of it is what a
 * config file may contain, and `z.output` of it is the config with defaults
 * applied.
 *
 * Groups of settings use `.prefault({})` so that their defaults apply even
 * when the group isn't in any config file.
 */
import { z } from 'zod';

/** The shared, committed config file, next to a project's `.yyp` file */
export const stitchConfigFilename = 'stitch.config.json';
/** The personal, git-ignored config file, next to a project's `.yyp` file */
export const stitchLocalConfigFilename = 'stitch.config.local.json';
/** The personal config file for all projects, in the user config dir */
export const stitchUserConfigFilename = 'config.json';

/** JSON Schema for all of the Stitch config files */
export const jsonSchemaUrl =
  'https://raw.githubusercontent.com/bscotch/stitch/develop/packages/config/schemas/stitch.config.schema.json';

export const diagnosticLevels = [
  'off',
  'hint',
  'info',
  'warning',
  'error',
] as const;
export type DiagnosticLevel = (typeof diagnosticLevels)[number];
const diagnosticLevel = z.enum(diagnosticLevels);

export const formatPresets = ['bscotch', 'standard'] as const;
export type FormatPreset = (typeof formatPresets)[number];

export const igorCompilers = ['vm', 'yyc'] as const;
export type IgorCompiler = (typeof igorCompilers)[number];

const allowedNames = z
  .array(z.string())
  .optional()
  .describe(
    'A list of regex patterns that new assets must match. Enforced by supported Stitch utilities.',
  );

export type NewSoundDefaults = z.infer<typeof newSoundDefaultsSchema>;
export const newSoundDefaultsSchema = z.object({
  mono: z
    .boolean()
    .optional()
    .describe(
      'Whether to default new sounds to mono. When not set, the default is stereo.',
    ),
});

export type GameConsoleLineStyle = z.infer<typeof gameConsoleLineStyleSchema>;
export const gameConsoleLineStyleSchema = z.looseObject({
  base: z
    .string()
    .optional()
    .describe(
      "Base style to apply to the matching line (e.g. 'color: #808080; font-weight: bold;')",
    ),
  description: z
    .string()
    .optional()
    .describe('A description of the rule, for debugging purposes.'),
  pattern: z
    .string()
    .describe(
      'A regex pattern to match against the line. Named capture groups can be referenced in styles.',
    ),
  caseSensitive: z
    .boolean()
    .optional()
    .describe(
      'If true, the pattern will be treated as case-sensitive. Default is false.',
    ),
  styles: z
    .record(z.string(), z.string())
    .optional()
    .describe(
      "A map of CSS styles to apply to named capture groups in the line, as a CSS string (e.g. 'color: #808080').",
    ),
});

export type GameConsoleStyle = z.infer<typeof gameConsoleStyleSchema>;
export const gameConsoleStyleSchema = z
  .looseObject({
    base: z
      .string()
      .optional()
      .describe(
        "Base style to apply to all lines, as a CSS string (e.g. 'color: #808080')",
      ),
    lines: z
      .array(gameConsoleLineStyleSchema)
      .optional()
      .describe(
        "An array of style rules to apply to lines of the game's STDOUT/STDERR. The first matching rule is used for a given line.",
      ),
  })
  .describe(
    "Styling rules for the game's STDOUT/STDERR for compatible runners.",
  );

export type DiagnosticsConfig = z.infer<typeof diagnosticsConfigSchema>;
export const diagnosticsConfigSchema = z
  .looseObject({
    suppressGroups: z
      .array(z.string())
      .default([])
      .describe(
        'Asset-tree folders (e.g. `Libraries/Vendor`) whose GML files get no diagnostics, along with their subfolders. Replaces any list set in a lower-priority config.',
      ),
    autoDeclaredGlobalsPrefixes: z
      .array(z.string())
      .default([])
      .describe(
        'Undeclared variables whose names start with one of these prefixes are assumed to be globals declared elsewhere (e.g. by an extension), instead of being reported. Replaces any list set in a lower-priority config.',
      ),
    missingDocs: diagnosticLevel
      .default('off')
      .describe(
        'Report global functions, constructors, etc. without doc comments.',
      ),
    mixedOperators: diagnosticLevel
      .default('off')
      .describe(
        'Report mixed operators without parentheses (e.g. `a && b || c`).',
      ),
    argumentEvaluationOrder: diagnosticLevel
      .default('off')
      .describe(
        'Report calls where more than one argument has side effects (GameMaker does not guarantee the order they run in).',
      ),
    argumentTypes: diagnosticLevel
      .default('warning')
      .describe(
        "Report arguments whose types clearly don't match the parameter.",
      ),
    deprecated: diagnosticLevel
      .default('hint')
      .describe(
        'Report uses of deprecated functions, variables and constants.',
      ),
  })
  .describe(
    "Diagnostic (problem-reporting) settings, used by Stitch's language server (including Stitch for VSCode) and `stitch check`.",
  );

const rankingWeight = (fallback: number) => z.number().min(0).default(fallback);

const completionRankingSchema = z
  .looseObject({
    expectedType: rankingWeight(4).describe(
      "In a function call's arguments, the weight of symbols whose type matches the parameter's type (e.g. sprites for a sprite parameter).",
    ),
    scope: rankingWeight(2).describe(
      "The weight of how close a symbol's scope is: locals and parameters, then instance variables, then project globals, then built-ins.",
    ),
    nearby: rankingWeight(2).describe(
      'The weight of symbols declared or referenced in the lines just above.',
    ),
    nearbyLines: rankingWeight(15).describe(
      'How many lines above count as nearby.',
    ),
    sameFile: rankingWeight(1).describe(
      'The weight of symbols declared in the same file.',
    ),
    recentEdit: rankingWeight(1).describe(
      'The weight of symbols declared in other files edited recently.',
    ),
    recentEditMinutes: rankingWeight(10).describe(
      'How many minutes an edit counts as recent.',
    ),
  })
  .describe(
    "Weights of the signals that order completions that match what's typed equally well. A weight of 0 turns its signal off.",
  );

/**
 * The contents of a Stitch config file (`stitch.config.json`,
 * `stitch.config.local.json` or `~/.stitch/config.json`), or of a set of
 * overrides. Every setting is optional.
 */
export type StitchConfigInput = z.input<typeof stitchConfigSchema>;

/**
 * The config that applies after combining the config files, with a value for
 * every setting that has a default. See `loadStitchConfig()`.
 */
export type StitchConfig = z.output<typeof stitchConfigSchema>;

export const stitchConfigSchema = z
  .looseObject({
    $schema: z.string().optional(),
    textureGroupAssignments: z
      .record(z.string(), z.string())
      .optional()
      .describe(
        'A map of resource tree paths to texture group names. Supported Stitch utilities will use this to assign sprites in those paths (recursively) to the specified texture group. The most specific match is the one that gets applied.',
      ),
    audioGroupAssignments: z
      .record(z.string(), z.string())
      .optional()
      .describe(
        'A map of resource tree paths to audio group names. Supported Stitch utilities will use this to assign sounds in those paths (recursively) to the specified audio group. The most specific match is the one that gets applied.',
      ),
    runtimeVersion: z
      .string()
      .optional()
      .describe(
        'When set, supported Stitch utilities will preferentially use this GameMaker runtime version.',
      ),
    newSpriteRules: z
      .looseObject({ allowedNames })
      .optional()
      .describe(
        'Rules for creating new sprite resources, followed by supported Stitch utilities.',
      ),
    newSoundRules: z
      .looseObject({
        allowedNames,
        defaults: z
          .record(z.string(), newSoundDefaultsSchema)
          .optional()
          .describe(
            'Default properties for new sound assets, by name pattern. E.g. `{".*":{ mono: true}}` defaults all new sounds to mono. The first matching pattern is used.',
          ),
      })
      .optional()
      .describe(
        'Rules for creating new sound resources, followed by supported Stitch utilities.',
      ),
    gameConsoleStyle: gameConsoleStyleSchema.optional(),
    diagnostics: diagnosticsConfigSchema.prefault({}),

    format: z
      .looseObject({
        preset: z
          .enum(formatPresets)
          .default('bscotch')
          .describe('The GML formatting style.'),
      })
      .prefault({})
      .describe('GML formatter settings.'),

    completion: z
      .looseObject({
        ignoredPrefix: z
          .string()
          .nullable()
          .default(null)
          .describe(
            'Symbols with this prefix are left out of completions, unless they are declared in the same file.',
          ),
        ranking: completionRankingSchema.prefault({}),
      })
      .prefault({})
      .describe('Code completion (autocomplete) settings.'),

    workspaceSymbols: z
      .looseObject({
        includeInstanceVariables: z
          .boolean()
          .default(true)
          .describe(
            'Include object, constructor and mixin variables in workspace symbol searches.',
          ),
        includeLocalVariables: z
          .boolean()
          .default(true)
          .describe(
            "Include the active file's local variables in workspace symbol searches.",
          ),
        maxResults: z
          .number()
          .int()
          .min(1)
          .default(30)
          .describe('The most workspace symbol search results.'),
      })
      .prefault({})
      .describe('Workspace symbol search settings.'),

    analysisDelay: z
      .number()
      .min(0)
      .default(50)
      .describe(
        "How long the language server waits (in ms) after an edit before re-analyzing. Requests that need up-to-date results don't wait.",
      ),

    run: z
      .looseObject({
        compiler: z
          .enum(igorCompilers)
          .default('vm')
          .describe(
            'The compiler to use when running or building the project.',
          ),
        config: z
          .string()
          .nullable()
          .default(null)
          .describe(
            "The project config to use when running or building the project. When not set, GameMaker's `Default` config is used.",
          ),
      })
      .prefault({})
      .describe('Settings for running and building the project with Igor.'),

    launcher: z
      .looseObject({
        ideCacheDir: z
          .string()
          .optional()
          .describe(
            'Where Stitch keeps the GameMaker IDEs it installs. These can add up to many GB. When not set (or empty), `~/.stitch/launcher/ide` is used.',
          ),
        downloadsDir: z
          .string()
          .optional()
          .describe(
            "Where GameMaker installers are downloaded to. When not set (or empty), the OS's Downloads folder is used.",
          ),
        sevenZipPath: z
          .string()
          .optional()
          .describe(
            "Path to a full 7-Zip build (`7z.exe`, with its `7z.dll`), used to unpack installers on Windows. When not set (or empty), it's looked for on the PATH and in its usual install location.",
          ),
        igorCacheDir: z
          .string()
          .optional()
          .describe(
            "Where Igor's per-project cache, temp and output dirs go. When not set (or empty), the OS's cache dir + `stitch/igor` is used.",
          ),
        igorCacheMaxAgeDays: z
          .number()
          .min(0)
          .default(14)
          .describe(
            'Igor cache entries unused for this many days are removed whenever Igor is run. 0 disables automatic pruning.',
          ),
      })
      .prefault({})
      .describe(
        'Machine-specific settings for how Stitch installs and runs GameMaker. These belong in the user or local config, not the shared project config.',
      ),

    gameMaker: z
      .looseObject({
        gmlSpecPaths: z
          .array(z.string())
          .default([])
          .describe(
            'Extra places to look for `GmlSpec.xml` files (or folders containing them), which define the built-in functions, variables and constants. Relative paths are relative to the project folder.',
          ),
        suppressUpdatePrompt: z
          .boolean()
          .default(true)
          .describe(
            "Prevent the GameMaker IDE's update prompt when Stitch opens a project in it.",
          ),
      })
      .prefault({})
      .describe(
        'Machine-specific settings for GameMaker itself. These belong in the user or local config, not the shared project config.',
      ),

    projects: z
      .looseObject({
        includePrefabs: z
          .boolean()
          .default(false)
          .describe(
            'Offer the projects inside `prefabs/` folders as loadable projects.',
          ),
      })
      .prefault({})
      .describe(
        'Settings for discovering projects. These apply before any project is loaded, so they only have an effect in the user config.',
      ),

    groups: z
      .looseObject({
        autoAssign: z
          .boolean()
          .default(true)
          .describe(
            'Automatically keep the texture and audio groups of sprites and sounds in line with the group assignments.',
          ),
      })
      .prefault({})
      .describe('Texture and audio group settings.'),

    sprites: z
      .looseObject({
        cleanOnSpineSpriteChange: z
          .boolean()
          .default(false)
          .describe(
            "Clear the project's Igor cache when a Spine sprite's files change, so the next run picks up the change.",
          ),
      })
      .prefault({})
      .describe('Sprite settings.'),
  })
  .describe(
    'Stitch configuration. Settings are combined from built-in defaults, the user config (`~/.stitch/config.json`), the project config (`stitch.config.json`) and the local project config (`stitch.config.local.json`), with later ones taking precedence. Stitch utilities may support subsets of this configuration.',
  );

/** The config that applies when nothing is set: every setting's default */
export const defaultStitchConfig: StitchConfig = stitchConfigSchema.parse({});
