/**
 * @file Helpers shared by the macOS and Linux platform layers.
 */
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import type { RunningProcess } from './types.ts';

const p = path.posix;

/** Recursively find entries matching a predicate, up to a depth */
export async function findEntries(
  dir: string,
  predicate: (name: string, isDir: boolean) => boolean,
  maxDepth: number,
): Promise<string[]> {
  const found: string[] = [];
  const walk = async (current: string, depth: number) => {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = p.join(current, entry.name);
      if (predicate(entry.name, entry.isDirectory())) {
        found.push(full);
      } else if (entry.isDirectory() && depth < maxDepth) {
        await walk(full, depth + 1);
      }
    }
  };
  await walk(dir, 0);
  return found;
}

/** Parse `ps -axo pid=,comm=` output */
export function parsePsOutput(output: string): RunningProcess[] {
  const processes: RunningProcess[] = [];
  for (const line of output.split('\n')) {
    const match = line.match(/^\s*(\d+)\s+(.+?)\s*$/);
    if (match) {
      processes.push({ pid: Number(match[1]), executable: match[2] });
    }
  }
  return processes;
}

export function killPosixProcess(pid: number): Promise<void> {
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // Already gone
  }
  return Promise.resolve();
}

/** Find an executable on a PATH-like string */
export function splitPath(pathVar: string | undefined, delimiter: string) {
  return (pathVar || '').split(delimiter).filter(Boolean);
}
