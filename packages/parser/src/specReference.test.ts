import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import {
  findReferenceEntries,
  referenceEntries,
  searchReference,
  summarizeSpecDescription,
  type ReferenceEntry,
} from './specReference.ts';
import { fallbackGmlSpecPath, readGmlSpec } from './spec.ts';

describe('GmlSpec reference', function () {
  let entries: ReferenceEntry[];

  before(async function () {
    entries = referenceEntries([await readGmlSpec(fallbackGmlSpecPath)]);
  });

  it('summarizes descriptions', function () {
    assert.equal(
      summarizeSpecDescription(
        'With this function you can sort an array. It is fast, e.g. very.',
      ),
      'Sort an array.',
    );
    assert.equal(
      summarizeSpecDescription(
        'This function returns the length, e.g. of a list. More.',
      ),
      'Returns the length, e.g. of a list.',
    );
    assert.equal(summarizeSpecDescription(undefined), '');
  });

  it('makes entries for every kind of built-in', function () {
    const sort = findReferenceEntries(entries, 'ARRAY_SORT');
    assert.equal(sort.length, 1);
    assert.equal(sort[0].kind, 'function');
    assert.equal(sort[0].group, 'array');
    assert.match(sort[0].signature, /^array_sort\(array: Array, /);
    assert.equal(
      findReferenceEntries(entries, 'ds_list_add')[0].group,
      'ds_list',
    );
    // Tiny groups are folded together
    assert.equal(findReferenceEntries(entries, 'clamp')[0].group, 'misc');
    assert.equal(findReferenceEntries(entries, 'c_white')[0].group, 'Color');
    assert.equal(findReferenceEntries(entries, 'x')[0].instance, true);
  });

  it('formats types like hover info does', function () {
    const [tags] = findReferenceEntries(entries, 'asset_get_tags');
    assert.equal(tags.returns, 'Array<String>');
    assert.match(tags.signature, /^asset_get_tags\(.*\): Array<String>$/);
    assert.equal(
      findReferenceEntries(entries, 'c_white')[0].signature,
      'c_white: Constant.Color',
    );
  });

  it('includes natives that the parser adds to the specs', function () {
    assert.equal(findReferenceEntries(entries, 'throw')[0].kind, 'function');
    assert.ok(
      findReferenceEntries(entries, 'SpriteInfo')[0].members?.some(
        (m) => m.name === 'frames',
      ),
    );
  });

  it('filters functions by parameter and return types', function () {
    const names = (options: object) =>
      searchReference(entries, '', options).map((e) => e.name);
    const takesArray = names({ takes: ['Array'] });
    assert.ok(takesArray.includes('array_push'));
    assert.ok(!takesArray.includes('show_debug_message'));
    assert.ok(names({ returns: 'Asset.GMSprite' }).includes('sprite_add'));
    // Combined with words
    assert.deepEqual(
      searchReference(entries, 'sort', { takes: ['Array'] })[0].name,
      'array_sort',
    );
    assert.deepEqual(names({}), []);
  });

  it('searches by words, best matches first, without deprecated ones', function () {
    const names = (query: string, options = {}) =>
      searchReference(entries, query, options).map((e) => e.name);
    assert.equal(names('array sort')[0], 'array_sort');
    assert.equal(names('string split')[0], 'string_split');
    assert.ok(names('length array').includes('array_length'));
    assert.ok(!names('array length').includes('array_length_1d'));
    assert.ok(
      names('array length', { includeDeprecated: true }).includes(
        'array_length_1d',
      ),
    );
    // Name patterns
    assert.ok(names('ds_map_*').every((n) => n.startsWith('ds_map_')));
    assert.deepEqual(names('nothing matches this'), []);
    // Constants can be found by their type
    assert.ok(
      names('blend mode', { kinds: ['constant'] })
        .slice(0, 5)
        .every((n) => n.startsWith('bm_')),
    );
  });
});
