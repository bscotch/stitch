/**
 * Telling the problems a change introduced apart from the ones that were
 * already there, for `stitch check --since`.
 */
import type { CheckResult } from './commands/check.ts';

/** A changed stretch of a file: `oldLines` lines from `oldStart` became `newLines` lines from `newStart` (1-based) */
export interface Hunk {
  /** With no `oldLines`: the old line the new ones were added after */
  oldStart: number;
  oldLines: number;
  /** With no `newLines`: the new line the old ones were removed after */
  newStart: number;
  newLines: number;
}

export interface FileDiff {
  /** The file's path before the change (differs from the current one if it was renamed) */
  oldPath: string;
  hunks: Hunk[];
}

/** Changed files that still exist, by their current path */
export type ProjectDiff = Map<string, FileDiff>;

/**
 * Parse the output of `git diff -U0 --src-prefix=a/ --dst-prefix=b/`.
 * Deleted files are left out.
 */
export function parseDiff(patch: string): ProjectDiff {
  const diff: ProjectDiff = new Map();
  let oldPath: string | undefined;
  let newPath: string | undefined;
  let hunks: Hunk[] = [];
  /** Content lines left in the current hunk (they can look like headers) */
  let content = 0;
  const finish = () => {
    if (newPath !== undefined) {
      diff.set(newPath, { oldPath: oldPath ?? newPath, hunks });
    }
    oldPath = newPath = undefined;
    hunks = [];
  };
  const filePath = (text: string, prefix: string) => {
    // Git adds a tab after names with spaces in them
    const name = text.replace(/\t$/, '');
    return name === '/dev/null' ? undefined : name.slice(prefix.length);
  };
  for (const line of patch.split('\n')) {
    if (content > 0) {
      if (line[0] === '+' || line[0] === '-') content--;
      continue;
    }
    if (line.startsWith('diff --git ')) {
      finish();
    } else if (line.startsWith('rename from ')) {
      oldPath = line.slice('rename from '.length);
    } else if (line.startsWith('rename to ')) {
      newPath = line.slice('rename to '.length);
    } else if (line.startsWith('--- ')) {
      oldPath = filePath(line.slice(4), 'a/');
    } else if (line.startsWith('+++ ')) {
      newPath = filePath(line.slice(4), 'b/');
    } else {
      const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (!hunk) continue;
      const [oldStart, oldLines, newStart, newLines] = [1, 2, 3, 4].map((i) =>
        hunk[i] === undefined ? 1 : Number(hunk[i]),
      );
      hunks.push({ oldStart, oldLines, newStart, newLines });
      content = oldLines + newLines;
    }
  }
  finish();
  return diff;
}

/**
 * Where a line of the current file was before the change: its old line
 * number, or the hunk that added or rewrote it.
 */
function locate(line: number, hunks: Hunk[]): number | Hunk {
  let shift = 0;
  for (const hunk of hunks) {
    const last = hunk.newLines
      ? hunk.newStart + hunk.newLines - 1
      : hunk.newStart;
    if (last < line) shift += hunk.oldLines - hunk.newLines;
    else if (hunk.newLines && hunk.newStart <= line) return hunk;
    else break;
  }
  return line + shift;
}

export interface SinceResults {
  /** Problems that weren't there before the change */
  results: CheckResult[];
  /** Problems that were already there */
  existing: CheckResult[];
  /**
   * Problems that are gone: the baseline's, with its paths and lines.
   * Includes those of deleted files, and (as a gone one plus a new one)
   * problems whose message changed.
   */
  fixed: CheckResult[];
}

/**
 * Split the current problems into new ones and ones the baseline already
 * had. A problem already existed if the baseline has the same one (code
 * and message):
 * - at the same place, for a line the change left alone (other changes may
 *   have moved it), or
 * - somewhere in the lines that were replaced, for a line the change added
 *   or rewrote. So editing a line without fixing its problem doesn't make
 *   the problem new.
 *
 * Each baseline problem accounts for one current problem at most.
 */
export function newResults(
  current: CheckResult[],
  baseline: CheckResult[],
  diff: ProjectDiff,
): SinceResults {
  const matched = new Set<CheckResult>();
  const unmatched = new Map<string, CheckResult[]>();
  for (const result of baseline) {
    const list = unmatched.get(result.file);
    if (list) list.push(result);
    else unmatched.set(result.file, [result]);
  }
  const take = (r: CheckResult, at: (old: CheckResult) => boolean) => {
    const list = unmatched.get(diff.get(r.file)?.oldPath ?? r.file);
    const index =
      list?.findIndex(
        (old) => old.code === r.code && old.message === r.message && at(old),
      ) ?? -1;
    if (index < 0) return false;
    matched.add(list![index]);
    list!.splice(index, 1);
    return true;
  };
  const located = current.map(
    (r) => [r, locate(r.line, diff.get(r.file)?.hunks ?? [])] as const,
  );
  const existing = new Set<CheckResult>();
  // Problems on untouched lines first: they have exactly one counterpart
  for (const [r, where] of located) {
    if (typeof where !== 'number') continue;
    if (take(r, (old) => old.line === where && old.column === r.column)) {
      existing.add(r);
    }
  }
  for (const [r, where] of located) {
    if (typeof where === 'number') continue;
    const matched = take(
      r,
      (old) =>
        old.line >= where.oldStart &&
        old.line < where.oldStart + where.oldLines,
    );
    if (matched) existing.add(r);
  }
  return {
    results: current.filter((r) => !existing.has(r)),
    existing: current.filter((r) => existing.has(r)),
    fixed: baseline.filter((r) => !matched.has(r)),
  };
}
