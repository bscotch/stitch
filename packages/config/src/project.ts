import {
  ensureGroups,
  joinPaths,
  listYyFiles,
  parsePath,
  Yy,
} from '@bscotch/yy';
import { ok } from 'node:assert';
import fsp from 'node:fs/promises';
import { resolve as resolvePath } from 'node:path';
import {
  findGroupAssignment,
  findGroupName,
  groupKinds,
  listGroupAssignments,
} from './groups.ts';
import {
  jsonSchemaUrl,
  stitchConfigFilename,
  type StitchConfigInput,
  stitchConfigSchema,
} from './schema.ts';

/**
 * Ensure that any texture/audio group assignments set in the config
 * (if found) are being applied to the appropriate assets. Returns the paths
 * of the yy files that were changed.
 *
 * @throws if any files could not be updated (after updating the rest)
 */
export async function applyGroupAssignments(
  yypPath: string,
): Promise<{ changed: string[] }> {
  yypPath = resolvePath(yypPath);
  const config = await loadProjectConfig(yypPath);
  const changed: string[] = [];
  const errors: Error[] = [];
  for (const kind of groupKinds) {
    const assignments = listGroupAssignments(kind, config);
    if (!assignments.length) continue;

    const yyKind = kind === 'audio' ? 'sounds' : 'sprites';
    const yys = await listYyFilesIfExists(
      joinPaths(parsePath(yypPath).parent, yyKind),
    );

    // Make sure the groups exist in the YYP file
    await ensureGroups(
      yypPath,
      kind,
      assignments.map((a) => a.group),
    );
    const yyp = await Yy.read(yypPath, 'project');
    const groupNames = (
      kind === 'audio' ? yyp.AudioGroups : yyp.TextureGroups
    ).map((g) => g.name);

    const results = await Promise.allSettled(
      yys.map(async ({ path }) => {
        const yy = await Yy.read(path, yyKind);
        const folder = yy.parent.path.match(/^folders[/\\](.*)\.yy$/)?.[1];
        const assignment =
          folder && findGroupAssignment(kind, folder, config)?.group;
        if (!assignment) return;
        const name = findGroupName(groupNames, assignment) ?? assignment;
        const field = kind === 'audio' ? 'audioGroupId' : 'textureGroupId';
        const data = yy as unknown as Record<typeof field, { name: string }>;
        if (data[field].name === name) return;
        data[field] = { name, path: `${kind}groups/${name}` } as any;
        await Yy.write(path, yy as any, yyKind, yyp);
        changed.push(path);
      }),
    );
    for (const result of results) {
      if (result.status === 'rejected') errors.push(result.reason as Error);
    }
  }
  if (errors.length) {
    throw new AggregateError(
      errors,
      `Could not update the groups of ${errors.length} asset(s):\n${errors
        .map((e) => e.message)
        .join('\n')}`,
    );
  }
  return { changed };
}

async function listYyFilesIfExists(dir: string) {
  return (await fileExists(dir)) ? await listYyFiles(dir) : [];
}

export async function ensureProjectConfig(yypPath: string): Promise<void> {
  const configPath = await findProjectConfigPath(yypPath);
  if (!(await fileExists(configPath.fullpath))) {
    await saveProjectConfig(yypPath, {});
  }
}

/**
 * Given a path to a GameMaker project's YYP file, load its Stitch Config file
 * (`stitch.config.json`) if it has one. Else return an empty config.
 *
 * This is the content of that one file, without defaults. For the config
 * that applies to the project, see `loadStitchConfig()`.
 *
 * @throws if the file isn't valid JSON or doesn't match the schema
 */
export async function loadProjectConfig(
  yypPath: string,
): Promise<StitchConfigInput> {
  const configPath = await findProjectConfigPath(yypPath);
  if (!(await fileExists(configPath.fullpath))) {
    return {};
  }
  try {
    const raw = await fsp.readFile(configPath.fullpath, 'utf8');
    const config: unknown = JSON.parse(raw);
    stitchConfigSchema.parse(config);
    return config as StitchConfigInput;
  } catch (err) {
    console.error(
      'Failed to load existing Stitch config. Check for syntax and content errors.',
    );
    throw err;
  }
}

/**
 * Replace a project's `stitch.config.json` file. Its formatting is not kept.
 * A `$schema` is added if the config doesn't have one.
 *
 * @throws if the config doesn't match the schema
 */
export async function saveProjectConfig(
  yypPath: string,
  config: StitchConfigInput,
) {
  const configPath = await findProjectConfigPath(yypPath);
  stitchConfigSchema.parse(config);
  await fsp.writeFile(
    configPath.fullpath,
    JSON.stringify({ $schema: jsonSchemaUrl, ...config }, null, 2),
    'utf8',
  );
}

/**
 * Given a path to a GameMaker project's YYP file, get
 * the path to where its config file should be. Asserts
 * existence of the yyp file.
 */
export async function findProjectConfigPath(yypPath: string) {
  ok(yypPath.endsWith('.yyp'), 'Target file must be a .yyp');
  ok(await fileExists(yypPath), 'yyp file not found');
  const configFile = joinPaths(
    parsePath(resolvePath(yypPath)).parent,
    stitchConfigFilename,
  );
  return parsePath(configFile);
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await fsp.access(path);
    return true;
  } catch {
    return false;
  }
}
