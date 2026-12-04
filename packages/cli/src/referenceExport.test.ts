import {
  fallbackGmlSpecPath,
  readGmlSpec,
  referenceEntries,
} from '@bscotch/gml-parser';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderReference } from './referenceExport.ts';

describe('Built-in reference export', function () {
  it('exports a folder of Markdown files', async function () {
    const entries = referenceEntries([await readGmlSpec(fallbackGmlSpecPath)]);
    const files = renderReference(entries, { source: 'a test' });
    assert.ok(files.has('index.md'));
    assert.ok(files.get('functions/array.md')!.includes('`array_sort('));
    assert.ok(!files.get('functions/array.md')!.includes('array_length_1d'));
    assert.ok(files.get('deprecated.md')!.includes('array_length_1d'));
    assert.ok(files.get('constants.md')!.includes('## Color'));
    assert.ok(files.get('index.md')!.includes('(functions/array.md)'));
  });
});
