/** Helpers for tests that run the CLI */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import { promisify } from 'node:util';

const cliPath = path.join(import.meta.dirname, 'cli.ts');
export const sampleProject = path.resolve(
  import.meta.dirname,
  '../../parser/samples/project',
);

export interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

/** Run the CLI in a folder */
export function stitch(cwd: string, ...args: string[]): Promise<Run> {
  return stitchWithEnv(cwd, {}, ...args);
}

/** Run the CLI in a folder, with extra environment variables */
export async function stitchWithEnv(
  cwd: string,
  env: Record<string, string>,
  ...args: string[]
): Promise<Run> {
  try {
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      [cliPath, ...args],
      { cwd, env: { ...process.env, ...env } },
    );
    return { code: 0, stdout, stderr };
  } catch (err) {
    const e = err as { code: number; stdout: string; stderr: string };
    return { code: e.code, stdout: e.stdout, stderr: e.stderr };
  }
}

const copies: string[] = [];
after(async () => {
  for (const dir of copies.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

/** A copy of the sample project, removed after the tests */
export async function copySampleProject(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'stitch-cli-'));
  copies.push(dir);
  await fs.cp(sampleProject, dir, { recursive: true });
  return dir;
}
