import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  functionMatchesTypes,
  splitUnionText,
  typeMatchesPattern,
} from './types.ts';

describe('Type patterns', function () {
  it('splits unions on top-level bars only', function () {
    assert.deepEqual(splitUnionText('Array<Real|String>|Undefined'), [
      'Array<Real|String>',
      'Undefined',
    ]);
  });

  it('matches type names, ignoring arguments and case', function () {
    assert.ok(typeMatchesPattern('Array<Real>|Undefined', 'Array'));
    assert.ok(typeMatchesPattern('Array<Real>', 'array'));
    assert.ok(typeMatchesPattern('Array<Real>', 'Array<Real>'));
    assert.ok(!typeMatchesPattern('Array<Real>', 'Array<String>'));
    assert.ok(!typeMatchesPattern('Real', 'Array'));
  });

  it('matches more specific names and globs', function () {
    assert.ok(typeMatchesPattern('Struct.Point', 'Struct'));
    assert.ok(typeMatchesPattern('Asset.GMSprite', 'Asset'));
    assert.ok(typeMatchesPattern('Asset.GMSprite', 'Asset.*'));
    assert.ok(typeMatchesPattern('Id.DsMap<Real>', 'Id.Ds*'));
    assert.ok(!typeMatchesPattern('Real', 'Rea'));
  });

  it('looks into arrays one level deep', function () {
    assert.ok(typeMatchesPattern('Array<Asset.GMSprite>', 'Asset.GMSprite'));
    assert.ok(
      !typeMatchesPattern('Array<Array<Asset.GMSprite>>', 'Asset.GMSprite'),
    );
    assert.ok(
      !typeMatchesPattern('Id.DsList<Asset.GMSprite>', 'Asset.GMSprite'),
    );
    assert.ok(
      typeMatchesPattern('Id.DsList<Asset.GMSprite>', '*<Asset.GMSprite>'),
    );
    assert.ok(
      !typeMatchesPattern('Array<Asset.GMSprite>', 'Asset.GMSprite', {
        arrayItems: false,
      }),
    );
  });

  it('only matches untyped things when asked to', function () {
    assert.ok(!typeMatchesPattern('Any', 'Array'));
    assert.ok(!typeMatchesPattern('Any', 'A*'));
    assert.ok(typeMatchesPattern('Any', 'Any'));
    assert.ok(typeMatchesPattern('Any', '*'));
  });

  it('matches functions by parameter and return types', function () {
    const fn = { params: ['Array<Real>', 'Real', 'Any'], returns: 'Bool' };
    assert.ok(functionMatchesTypes(fn, {}));
    assert.ok(functionMatchesTypes(fn, { takes: ['Array', 'Real'] }));
    assert.ok(!functionMatchesTypes(fn, { takes: ['Array', 'String'] }));
    assert.ok(functionMatchesTypes(fn, { returns: 'Bool' }));
    assert.ok(!functionMatchesTypes(fn, { returns: 'Real' }));
  });
});
