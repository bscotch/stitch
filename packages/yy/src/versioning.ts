import fsp from 'node:fs/promises';
import { assert, joinPaths, parsePath } from './types/utility.ts';

export interface ProjectVersionUpdate {
  /** Path to the options file that was changed */
  file: string;
  /** The name of the field (or XML element) that was changed */
  field: string;
  from: string;
  to: string;
}

/**
 * Set the project version in all options files, returning the list
 * of fields whose values changed. The following are set:
 *
 * - `option_<platform>_version` in each `options_<platform>.yy` file in the options folder
 * - `option_<platform>_next_version` in the same files. (Only Opera GX has
 *   one: it is the version used for the next GX.games upload, while
 *   `option_operagx_version` is the last *uploaded* version. The separate
 *   Opera GX mod versions are not changed.)
 * - `<DisplayVersion>` in any Switch `*.nmeta` file in the options folder.
 *   (`<ReleaseVersion>` is not changed, since it cannot be inferred from
 *   the version string.)
 *
 * Can use one of:
 *    + "0.0.0.0" syntax (exactly as GameMaker stores versions)
 *    + "0.0.0" syntax (semver without prereleases -- the 4th value will always be 0)
 *    + "0.0.0-rc.0" syntax (the 4th number will be the RC number)
 * The four numbers will appear in all cases as the string "major.minor.patch.candidate"
 *
 * Throws if no version field could be found in the project's options.
 */
export async function setProjectVersion(
  yypPath: string,
  versionString: string,
): Promise<ProjectVersionUpdate[]> {
  assert(
    yypPath.endsWith('.yyp'),
    'First argument must be a path to a .yyp file',
  );
  const version = normalizeVersionString(versionString);
  // (The parent is undefined if the path is just a file name)
  const projectFolder = parsePath(yypPath).parent ?? '.';
  const optionsDir = joinPaths(projectFolder, 'options');
  let optionsFiles: string[];
  try {
    optionsFiles = await listFiles(optionsDir, ['.yy', '.nmeta']);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`Options folder not found: ${optionsDir}`);
    }
    throw err;
  }

  const updates: ProjectVersionUpdate[] = [];
  let fieldsFound = 0;
  for (const file of optionsFiles) {
    const { ext, filename } = parsePath(file);
    let pattern: RegExp;
    if (ext === '.yy') {
      // The fields are named after the platform, which is also in the file
      // name, e.g. "option_windows_version" in "options_windows.yy"
      const platform = filename.match(/^options_(.+)\.yy$/)?.[1];
      if (!platform) continue;
      pattern = new RegExp(
        `(?<pre>"(?<field>option_${escapeRegExp(platform)}(?:_next)?_version)"\\s*:\\s*")(?<value>[^"]*)`,
        'g',
      );
    } else {
      // Switch *.nmeta files use an XML format
      pattern =
        /(?<pre><(?<field>DisplayVersion)>)(?<value>[^<]*)(?=<\/DisplayVersion>)/g;
    }
    const content = await fsp.readFile(file, 'utf8');
    const newContent = content.replace(pattern, (...args) => {
      const { pre, field, value } = args.at(-1) as Record<string, string>;
      fieldsFound++;
      if (value !== version) {
        updates.push({ file, field, from: value, to: version });
      }
      return `${pre}${version}`;
    });
    if (newContent !== content) {
      await fsp.writeFile(file, newContent);
    }
  }
  assert(fieldsFound, `No version fields found in the files in ${optionsDir}`);
  return updates;
}

/** Convert a supported version string into GameMaker's "0.0.0.0" format. */
function normalizeVersionString(versionString: string): string {
  const parts = versionString.match(
    /^(?<major>\d+)\.(?<minor>\d+)\.(?<patch>\d+)(?:\.(?<revision>\d+)|-rc\.(?<candidate>\d+))?$/,
  );
  if (!parts) {
    throw new Error(`Version string ${versionString} is not a valid format.`);
  }
  const { major, minor, patch, revision, candidate } = parts.groups as {
    [part: string]: string;
  };
  return [major, minor, patch, candidate || revision || '0'].join('.');
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Get the files found in `dir`, recursively, as full paths. Only include
 * specified extensions.
 */
async function listFiles(
  dir: string,
  allowedExtensions: `.${string}`[],
): Promise<string[]> {
  let results: string[] = [];
  const list = await fsp.readdir(dir, { withFileTypes: true });
  for (const dirent of list) {
    const fullPath = joinPaths(dir, dirent.name);
    if (dirent.isDirectory()) {
      results = results.concat(await listFiles(fullPath, allowedExtensions));
    } else if (allowedExtensions.includes(parsePath(dirent.name).ext)) {
      results.push(fullPath);
    }
  }
  return results;
}
