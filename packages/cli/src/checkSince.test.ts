import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { newResults, parseDiff } from './checkSince.ts';
import type { CheckResult } from './commands/check.ts';

function problem(
  file: string,
  line: number,
  message = 'Bad',
  column = 1,
): CheckResult {
  return {
    file,
    line,
    column,
    endLine: line,
    endColumn: column + 1,
    severity: 'warning',
    code: 'undeclared-variable',
    message,
  };
}

/** The lines of the new problems, as `file:line` */
function added(
  current: CheckResult[],
  baseline: CheckResult[],
  patch: string,
): string[] {
  const { results, existing, fixed } = newResults(
    current,
    baseline,
    parseDiff(patch),
  );
  assert.equal(results.length + existing.length, current.length);
  assert.equal(existing.length + fixed.length, baseline.length);
  return results.map((r) => `${r.file}:${r.line}`);
}

describe('check --since', function () {
  it('parses diffs', function () {
    const diff = parseDiff(
      [
        'diff --git a/scripts/A/A.gml b/scripts/A/A.gml',
        'index 1111111..2222222 100644',
        '--- a/scripts/A/A.gml',
        '+++ b/scripts/A/A.gml',
        '@@ -0,0 +1,2 @@',
        '+// One',
        '+++ b/not/a/header.gml',
        '@@ -5 +7 @@ function context()',
        '--- a/not/a/header.gml',
        '+changed',
        '\\ No newline at end of file',
        'diff --git a/scripts/Old/Old.gml b/scripts/New/New.gml',
        'similarity index 100%',
        'rename from scripts/Old/Old.gml',
        'rename to scripts/New/New.gml',
        'diff --git a/scripts/Gone/Gone.gml b/scripts/Gone/Gone.gml',
        'deleted file mode 100644',
        '--- a/scripts/Gone/Gone.gml',
        '+++ /dev/null',
        '@@ -1,2 +0,0 @@',
        '-a',
        '-b',
        'diff --git a/scripts/With Space/s.gml b/scripts/With Space/s.gml',
        '--- a/scripts/With Space/s.gml\t',
        '+++ b/scripts/With Space/s.gml\t',
        '@@ -3,2 +2,0 @@',
        '-a',
        '-b',
        '',
      ].join('\n'),
    );
    assert.deepEqual(Object.fromEntries(diff), {
      'scripts/A/A.gml': {
        oldPath: 'scripts/A/A.gml',
        hunks: [
          { oldStart: 0, oldLines: 0, newStart: 1, newLines: 2 },
          { oldStart: 5, oldLines: 1, newStart: 7, newLines: 1 },
        ],
      },
      'scripts/New/New.gml': { oldPath: 'scripts/Old/Old.gml', hunks: [] },
      'scripts/With Space/s.gml': {
        oldPath: 'scripts/With Space/s.gml',
        hunks: [{ oldStart: 3, oldLines: 2, newStart: 2, newLines: 0 }],
      },
    });
  });

  it('follows problems that moved', function () {
    // Two lines added at the top, old lines 5-6 removed, old line 9 rewritten
    const patch = [
      '--- a/a.gml',
      '+++ b/a.gml',
      '@@ -0,0 +1,2 @@',
      '+x',
      '+x',
      '@@ -5,2 +6,0 @@',
      '-x',
      '-x',
      '@@ -9 +9 @@',
      '-x',
      '+x',
    ].join('\n');
    assert.deepEqual(
      added(
        [
          problem('a.gml', 2), // On an added line
          problem('a.gml', 5), // Was on line 3
          problem('a.gml', 6), // Was on line 4, but in another column
          problem('a.gml', 8), // Was on line 8 (2 added and 2 removed above)
          problem('a.gml', 9), // Rewritten, with the same problem
          problem('a.gml', 9, 'Other'), // Rewritten, with a new one
          problem('a.gml', 10), // Was on line 10, without a problem
          problem('b.gml', 1), // Unchanged file
          problem('b.gml', 2), // Unchanged file, new problem
          problem('new.gml', 1),
        ],
        [
          problem('a.gml', 3),
          problem('a.gml', 4, 'Bad', 5),
          problem('a.gml', 8),
          problem('a.gml', 9),
          problem('b.gml', 1),
        ],
        patch,
      ),
      ['a.gml:2', 'a.gml:6', 'a.gml:9', 'a.gml:10', 'b.gml:2', 'new.gml:1'],
    );
  });

  it('lists the problems that are gone', function () {
    const patch = [
      'diff --git a/old.gml b/new.gml',
      'rename from old.gml',
      'rename to new.gml',
      '--- a/old.gml',
      '+++ b/new.gml',
      '@@ -2 +2 @@',
      '-x',
      '+x',
    ].join('\n');
    const { fixed } = newResults(
      [problem('new.gml', 1), problem('new.gml', 2, 'Renamed')],
      [
        problem('old.gml', 1),
        problem('old.gml', 2, 'Was'),
        problem('old.gml', 5),
        problem('deleted.gml', 1),
      ],
      parseDiff(patch),
    );
    assert.deepEqual(
      fixed.map((r) => `${r.file}:${r.line}`),
      ['old.gml:2', 'old.gml:5', 'deleted.gml:1'],
    );
  });

  it('counts repeated problems', function () {
    // One line became three, each with the problem the one had
    const patch = ['--- a/a.gml', '+++ b/a.gml', '@@ -2 +2,3 @@'].join('\n');
    assert.deepEqual(
      added(
        [problem('a.gml', 2), problem('a.gml', 3), problem('a.gml', 4)],
        [problem('a.gml', 2)],
        patch,
      ),
      ['a.gml:3', 'a.gml:4'],
    );
  });

  it('follows renamed files', function () {
    const patch = [
      'diff --git a/old.gml b/new.gml',
      'rename from old.gml',
      'rename to new.gml',
      '--- a/old.gml',
      '+++ b/new.gml',
      '@@ -1,0 +2 @@',
      '+x',
    ].join('\n');
    assert.deepEqual(
      added(
        [problem('new.gml', 1), problem('new.gml', 2), problem('new.gml', 4)],
        [problem('old.gml', 1), problem('old.gml', 3)],
        patch,
      ),
      ['new.gml:2'],
    );
  });
});
