/**
 * Reading a project's past from git, for `stitch check --since`.
 *
 * Nothing here writes to the repository or its working tree: git is only
 * asked to read, and everything that gets written goes into a temp folder.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseDiff, type ProjectDiff } from './checkSince.ts';
import { CliError } from './context.ts';

interface GitResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function git(
  cwd: string,
  args: string[],
  options: { input?: string; env?: Record<string, string> } = {},
): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, {
      cwd,
      windowsHide: true,
      env: {
        ...process.env,
        // Don't refresh the repository's index (as `git diff` would), so
        // that this never holds a lock the user's own git commands need.
        GIT_OPTIONAL_LOCKS: '0',
        ...options.env,
      },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d) => (stdout += d));
    child.stderr.setEncoding('utf8').on('data', (d) => (stderr += d));
    child.on('error', (err) =>
      reject(
        (err as NodeJS.ErrnoException).code === 'ENOENT'
          ? new CliError('--since needs git, which was not found.')
          : err,
      ),
    );
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.on('error', () => undefined);
    child.stdin.end(options.input);
  });
}

async function gitOutput(
  cwd: string,
  args: string[],
  options?: { input?: string; env?: Record<string, string> },
): Promise<string> {
  const result = await git(cwd, args, options);
  if (result.code !== 0) {
    throw new CliError(
      `git ${args[0]} failed: ${result.stderr.trim() || `exit code ${result.code}`}`,
    );
  }
  return result.stdout;
}

/**
 * The commit a ref (branch, tag, `HEAD~2`, hash, ...) points to
 * @param option The option the ref was given with, for error messages
 */
export async function resolveCommit(
  dir: string,
  ref: string,
  option = '--since',
): Promise<string> {
  const inRepo = await git(dir, ['rev-parse', '--show-toplevel']);
  if (inRepo.code !== 0) {
    throw new CliError(
      `${option} needs a git repository, and ${dir} isn't in one.`,
    );
  }
  const commit = await git(dir, [
    'rev-parse',
    '--verify',
    '--quiet',
    '--end-of-options',
    `${ref}^{commit}`,
  ]);
  if (commit.code !== 0) {
    throw new CliError(
      `${option}: "${ref}" is not a commit in this repository.`,
    );
  }
  return commit.stdout.trim();
}

/** The files a project is loaded and analyzed from */
const projectFile = /\.(yyp|yy|gml)$/i;

/**
 * Write a project's files, as of a commit, into a folder. Only the files
 * the analysis reads (not images, sounds, ...).
 * @param yypPath The project's current `.yyp` file
 * @param into An existing, empty folder
 * @returns The `.yyp` file in the folder, or `undefined` if the commit
 * has no project in that place.
 */
export async function exportProjectAt(
  yypPath: string,
  commit: string,
  into: string,
): Promise<string | undefined> {
  const dir = path.dirname(yypPath);
  // Paths relative to the project folder, where git runs
  const files = (
    await gitOutput(dir, ['ls-tree', '-r', '-z', '--name-only', commit])
  )
    .split('\0')
    .filter((file) => projectFile.test(file));
  const yyps = files.filter(
    (file) => !file.includes('/') && file.toLowerCase().endsWith('.yyp'),
  );
  const yyp = yyps.find((file) => file === path.basename(yypPath)) ?? yyps[0];
  if (!yyp) return undefined;

  // The files are checked out from an index of our own, so that the
  // repository's index and working tree aren't involved.
  const env = { GIT_INDEX_FILE: path.join(into, 'index') };
  const out = path.join(into, 'files');
  await gitOutput(dir, ['read-tree', commit], { env });
  await gitOutput(
    dir,
    [
      'checkout-index',
      '-z',
      '--stdin',
      `--prefix=${out.replaceAll('\\', '/')}/`,
    ],
    { env, input: files.join('\0') },
  );
  // Files land at their paths in the repository
  const prefix = (await gitOutput(dir, ['rev-parse', '--show-prefix'])).trim();
  return path.join(out, prefix, yyp);
}

/**
 * How a project's GML files differ between a commit and either the files
 * on disk or another commit (`until`), with paths relative to the project
 * folder.
 */
export async function diffSince(
  yypPath: string,
  commit: string,
  until?: string,
): Promise<ProjectDiff> {
  const patch = await gitOutput(path.dirname(yypPath), [
    '-c',
    'core.quotePath=false',
    'diff',
    '-U0',
    '-M',
    '--relative',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--src-prefix=a/',
    '--dst-prefix=b/',
    commit,
    ...(until ? [until] : []),
    '--',
    ':(icase)*.gml',
  ]);
  return parseDiff(patch);
}

/** What the temp folders are named, so that leftovers can be recognized */
const tempPrefix = 'stitch-check-';
const staleAfterMs = 24 * 60 * 60 * 1000;

/**
 * Remove temp folders that earlier runs left behind (which takes them
 * being killed outright).
 */
async function removeStaleTempDirs() {
  const tmp = os.tmpdir();
  const names = await fs.promises.readdir(tmp).catch(() => []);
  for (const name of names) {
    if (!name.startsWith(tempPrefix)) continue;
    const dir = path.join(tmp, name);
    try {
      const stat = await fs.promises.stat(dir);
      if (stat.isDirectory() && Date.now() - stat.mtimeMs > staleAfterMs) {
        await fs.promises.rm(dir, { recursive: true, force: true });
      }
    } catch {
      // Another run's, or already gone
    }
  }
}

/**
 * Do something with a temp folder, which is removed afterwards: when done,
 * on errors, and when the process exits or is interrupted in the meantime.
 */
export async function withTempDir<T>(
  use: (dir: string) => Promise<T>,
): Promise<T> {
  await removeStaleTempDirs();
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), tempPrefix));
  const remove = () => {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // Left for a later run to remove
    }
  };
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
  const interrupted = (signal: NodeJS.Signals) => {
    remove();
    // Having a listener kept the signal from ending the process
    for (const s of signals) process.off(s, interrupted);
    process.kill(process.pid, signal);
  };
  process.on('exit', remove);
  for (const signal of signals) process.on(signal, interrupted);
  try {
    return await use(dir);
  } finally {
    process.off('exit', remove);
    for (const signal of signals) process.off(signal, interrupted);
    remove();
  }
}
