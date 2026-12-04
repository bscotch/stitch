/**
 * Combining a project's own settings (its `stitch.config.json`) with those
 * of the editor (or CLI) using the server.
 */
import type { GameMakerProject } from '@bscotch/gamemaker-project';
import type { GmlServerSettings } from './protocol.ts';

export type DiagnosticsSettings = NonNullable<GmlServerSettings['diagnostics']>;

/** The `diagnostics` section of a project's `stitch.config.json` */
export type DiagnosticsConfig = NonNullable<
  GameMakerProject['config']['diagnostics']
>;

const union = (...lists: (string[] | undefined)[]): string[] | undefined => {
  const all = lists.flatMap((l) => l ?? []);
  return all.length ? [...new Set(all)] : undefined;
};

/**
 * The diagnostic settings to use: a project's (from its `stitch.config.json`),
 * with levels set by the editor or CLI taking precedence. Lists (suppressed
 * groups, auto-declared prefixes) are combined.
 */
export function effectiveDiagnostics(
  config: DiagnosticsConfig | undefined,
  settings: GmlServerSettings['diagnostics'],
): DiagnosticsSettings {
  const result: DiagnosticsSettings = {};
  for (const key of [
    'missingDocs',
    'mixedOperators',
    'argumentEvaluationOrder',
    'argumentTypes',
    'deprecated',
  ] as const) {
    const level = settings?.[key] ?? config?.[key];
    if (level) result[key] = level;
  }
  const suppressGroups = union(
    config?.suppressGroups,
    settings?.suppressGroups,
  );
  if (suppressGroups) result.suppressGroups = suppressGroups;
  const prefixes = union(
    config?.autoDeclaredGlobalsPrefixes,
    settings?.autoDeclaredGlobalsPrefixes,
  );
  if (prefixes) result.autoDeclaredGlobalsPrefixes = prefixes;
  return result;
}

/** Settings with a project's diagnostic settings applied */
export function withProjectSettings(
  project: GameMakerProject,
  settings: GmlServerSettings,
): GmlServerSettings {
  return {
    ...settings,
    diagnostics: effectiveDiagnostics(
      project.config.diagnostics,
      settings.diagnostics,
    ),
  };
}
