/**
 * Commands that delete and move assets and folders: `stitch delete`,
 * `stitch move` and `stitch folder ...`.
 */
import { cliName } from '../cliName.ts';
import {
  GameMakerProjectError,
  planDeletion,
  type Asset,
  type GameMakerProject,
} from '@bscotch/gamemaker-project';
import { ProjectSession } from '@bscotch/gml-language-server';
import { ids, listCodeDependencies } from '@bscotch/gml-parser';
import {
  jsonOption,
  printJson,
  projectOption,
  specOption,
  type Command,
} from '../command.ts';
import { CliError, findProject, findProjectSpecs } from '../context.ts';
import { changeProject, locate } from './project.ts';

//#region delete

interface UseReport {
  /** The asset that uses the deleted one */
  asset: string;
  /** How: `parent` (its parent object), `ref` (in its yy file) or `code` */
  relationship: 'parent' | 'ref' | 'code';
  /** For `code`: where (`file:line`) */
  locations?: string[];
}

interface DeleteReport {
  dryRun: boolean;
  deleted: boolean;
  assets: { name: string; kind: string }[];
  folders: string[];
  /** Assets being deleted that other assets still use */
  used: { asset: string; usedBy: UseReport[] }[];
  /** After deleting: assets whose yy files still refer to a deleted one */
  danglingReferences?: string[];
}

function requireFolder(project: GameMakerProject, folder: string): string {
  const normalized = folder.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const found = project.folders.find(
    (f) => f.toLowerCase() === normalized.toLowerCase(),
  );
  if (!found) {
    throw new CliError(`There is no folder "${folder}" in the asset tree.`);
  }
  return found;
}

/** What uses each targeted asset, including where in code */
function listUses(
  session: ProjectSession,
  plan: ReturnType<typeof planDeletion>,
  dependencies: ReturnType<typeof listCodeDependencies>,
): DeleteReport['used'] {
  const used: DeleteReport['used'] = [];
  for (const [asset, users] of plan.referenced) {
    const usedBy: UseReport[] = [];
    for (const user of users) {
      const code = dependencies.filter(
        (d) =>
          d.requirement.name === asset.name && d.requiredBy.name === user.name,
      );
      if (!code.length) {
        usedBy.push({
          asset: user.name,
          relationship:
            asset.isKind('objects') &&
            user.isKind('objects') &&
            user.parentName === asset.name
              ? 'parent'
              : 'ref',
        });
        continue;
      }
      const locations = new Set<string>();
      for (const dep of code) {
        const symbol = session.analyzer.table.findMember(
          ids.globalShape,
          dep.symbol!,
        );
        for (const ref of symbol
          ? session.queries.referencesTo(symbol.id)
          : []) {
          if (session.sourceFile(ref.file)?.asset !== user.name) continue;
          locations.add(locate(session, ref)!);
        }
      }
      usedBy.push({
        asset: user.name,
        relationship: 'code',
        locations: [...locations].sort((a, b) =>
          a.localeCompare(b, undefined, { numeric: true }),
        ),
      });
    }
    used.push({ asset: asset.name, usedBy });
  }
  return used.sort((a, b) => a.asset.localeCompare(b.asset));
}

function formatUses(used: DeleteReport['used']): string[] {
  const lines: string[] = [];
  for (const { asset, usedBy } of used) {
    lines.push(`${asset} is used by:`);
    for (const use of usedBy) {
      const how =
        use.relationship === 'code'
          ? `code: ${use.locations!.join(', ')}`
          : use.relationship === 'parent'
            ? 'its parent object'
            : 'a reference in its .yy file';
      lines.push(`  ${use.asset} (${how})`);
    }
  }
  return lines;
}

const deleteCommand: Command = {
  name: 'delete',
  args: '<assets...>',
  summary:
    'Delete assets (and asset-tree folders), after checking what uses them.',
  description: [
    'Deletes the assets and their files, and removes them from the project.',
    '',
    'First checks whether any other assets use them: in code, as a parent',
    "object, or in their .yy files (an object's sprite, a room's instances,",
    '...). If any do, nothing is deleted unless --force is given, and what',
    'uses them is listed, with `file:line` for code. With --force, references',
    "in .yy files are cleaned up where that's safe (e.g. objects lose a",
    'deleted sprite or parent, rooms lose instances of a deleted object), and',
    'any that remain are listed. References in code are left as they are.',
  ].join('\n'),
  options: {
    folder: {
      type: 'string',
      multiple: true,
      placeholder: '<path>',
      description:
        'An asset-tree folder to delete, with its subfolders and all of their assets (repeatable).',
    },
    'dry-run': {
      type: 'boolean',
      description: 'List what would be deleted, and what uses it.',
    },
    force: {
      type: 'boolean',
      description: 'Delete even if other assets use what is being deleted.',
    },
    ...jsonOption,
    ...projectOption,
    ...specOption,
  },
  examples: [
    `${cliName} delete o_old_enemy sp_old_enemy --dry-run`,
    `${cliName} delete --folder Prototypes/Unused`,
  ],
  async run({ positionals, values }) {
    const folderArgs = (values.folder as string[] | undefined) ?? [];
    if (!positionals.length && !folderArgs.length) {
      throw new CliError('Give the assets (or --folder) to delete.');
    }
    const yypPath = await findProject({
      project: values.project as string | undefined,
    });
    const session = await ProjectSession.open(yypPath, {
      specs:
        (values.spec as string[] | undefined) ??
        (await findProjectSpecs(yypPath)),
    });
    try {
      const project = session.project;
      const assets: Asset[] = positionals.map((name) => {
        const asset = project.getAsset(name);
        if (!asset) throw new CliError(`There is no asset named "${name}".`);
        return asset;
      });
      const folders = folderArgs.map((f) => requireFolder(project, f));
      const dependencies = listCodeDependencies(project, session.analyzer);
      const plan = planDeletion(project, { assets, folders, dependencies });
      const used = listUses(session, plan, dependencies);
      const dryRun = !!values['dry-run'];
      const report: DeleteReport = {
        dryRun,
        deleted: false,
        assets: plan.all.assets
          .map((a) => ({ name: a.name, kind: a.kind }))
          .sort(
            (a, b) =>
              a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name),
          ),
        folders: plan.all.folders,
        used,
      };
      const blocked = used.length > 0 && !values.force;
      if (!dryRun && !blocked) {
        try {
          const result = await project.deleteAssets(plan.all.assets, {
            folders: plan.all.folders,
          });
          report.deleted = true;
          report.danglingReferences = result.danglingReferences;
        } catch (err) {
          if (err instanceof GameMakerProjectError) {
            throw new CliError(err.message);
          }
          throw err;
        }
      }

      if (values.json) printJson(report);
      else if (dryRun || report.deleted) {
        for (const a of report.assets) console.log(`${a.kind}\t${a.name}`);
        for (const f of report.folders) console.log(`folder\t${f}`);
      }
      const summary = `${report.assets.length} asset${report.assets.length === 1 ? '' : 's'}${report.folders.length ? ` and ${report.folders.length} folder${report.folders.length === 1 ? '' : 's'}` : ''}`;
      const uses = formatUses(used);
      if (dryRun) {
        console.error([`Would delete ${summary}.`, ...uses].join('\n'));
        return 0;
      }
      if (blocked) {
        console.error(
          [
            `Deleted nothing: other assets use what would be deleted. Use --force to delete anyway.`,
            ...uses,
          ].join('\n'),
        );
        return 1;
      }
      const lines = [`Deleted ${summary}.`];
      // (References in yy files were cleaned up, or are dangling)
      const inCode = used
        .map((u) => ({
          ...u,
          usedBy: u.usedBy.filter((b) => b.relationship === 'code'),
        }))
        .filter((u) => u.usedBy.length);
      if (inCode.length) {
        lines.push(
          'Code that still refers to them (fix it by hand):',
          ...formatUses(inCode),
        );
      }
      if (report.danglingReferences?.length) {
        lines.push(
          `These assets still refer to a deleted asset in their .yy files: ${report.danglingReferences.join(', ')}`,
        );
      }
      console.error(lines.join('\n'));
      return 0;
    } finally {
      session.dispose();
    }
  },
};

//#endregion

//#region move and folders

const move: Command = {
  name: 'move',
  args: '<assets...> <folder>',
  summary: 'Move assets to an asset-tree folder (created if needed).',
  options: { ...projectOption },
  examples: [`${cliName} move o_bat o_rat Enemies/Small`],
  async run({ positionals, values }) {
    const folder = positionals.at(-1);
    const names = positionals.slice(0, -1);
    if (!folder || !names.length) {
      throw new CliError('Give the assets to move, then the folder.');
    }
    await changeProject(values, async (project) => {
      const assets = names.map((name) => project.requireAsset(name));
      for (const asset of assets) await project.moveAsset(asset, folder);
      console.error(
        `Moved ${assets.length} asset${assets.length === 1 ? '' : 's'} to ${assets[0].folder}.`,
      );
    });
  },
};

const folderCreate: Command = {
  name: 'folder create',
  args: '<path>',
  summary: 'Create an asset-tree folder (and any missing parent folders).',
  options: { ...projectOption },
  examples: [`${cliName} folder create Gameplay/Enemies`],
  async run({ positionals, values }) {
    const [folder] = positionals;
    if (!folder) throw new CliError('Give the folder to create.');
    await changeProject(values, async (project) => {
      console.log(await project.createFolder(folder));
    });
  },
};

const folderRename: Command = {
  name: 'folder rename',
  args: '<from> <to>',
  summary:
    'Rename or move an asset-tree folder, with its subfolders and assets.',
  description: `Give the whole new path: \`${cliName} folder rename Enemies Gameplay/Enemies\` moves \`Enemies\` into \`Gameplay\`. If the new folder already exists, the two are merged. Texture and audio group assignments in stitch.config.json follow the folder.`,
  options: { ...jsonOption, ...projectOption },
  examples: [
    `${cliName} folder rename Enemies Foes`,
    `${cliName} folder rename Enemies Gameplay/Enemies`,
  ],
  async run({ positionals, values }) {
    const [from, to] = positionals;
    if (!from || !to) {
      throw new CliError('Give the folder, then its new path.');
    }
    await changeProject(values, async (project) => {
      const result = await project.renameFolder(
        requireFolder(project, from),
        to,
      );
      if (values.json) {
        printJson({
          folders: result.movedFolders,
          assets: result.movedAssets.map((a) => a.name).sort(),
        });
      } else {
        for (const folder of result.movedFolders) console.log(folder);
      }
      console.error(
        `Moved ${result.movedFolders.length} folder${result.movedFolders.length === 1 ? '' : 's'} and ${result.movedAssets.length} asset${result.movedAssets.length === 1 ? '' : 's'}.`,
      );
    });
  },
};

const folderDelete: Command = {
  name: 'folder delete',
  args: '<path>',
  summary: 'Delete an empty asset-tree folder (and its empty subfolders).',
  description: `To delete a folder along with its assets, use \`${cliName} delete --folder <path>\`.`,
  options: { ...projectOption },
  examples: [`${cliName} folder delete Old/Empty`],
  async run({ positionals, values }) {
    const [folder] = positionals;
    if (!folder) throw new CliError('Give the folder to delete.');
    await changeProject(values, async (project) => {
      const found = requireFolder(project, folder);
      const assets = project.listAssetsInFolder(found, { recursive: true });
      if (assets.length) {
        throw new CliError(
          `"${found}" contains ${assets.length} asset${assets.length === 1 ? '' : 's'}. To delete them too, use \`${cliName} delete --folder "${found}"\`.`,
        );
      }
      await project.deleteFolder(found);
    });
  },
};

//#endregion

export const organizeCommands: Command[] = [
  deleteCommand,
  move,
  folderCreate,
  folderRename,
  folderDelete,
];
