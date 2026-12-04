import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { effectiveDiagnostics } from './settings.ts';

describe('effectiveDiagnostics', function () {
  it("uses the project's settings, overridden by the editor's", function () {
    assert.deepEqual(
      effectiveDiagnostics(
        {
          suppressGroups: ['Vendor'],
          autoDeclaredGlobalsPrefixes: ['GM_'],
          deprecated: 'warning',
          missingDocs: 'info',
        },
        {
          suppressGroups: ['Vendor', 'Mine'],
          missingDocs: 'off',
          argumentTypes: 'error',
        },
      ),
      {
        suppressGroups: ['Vendor', 'Mine'],
        autoDeclaredGlobalsPrefixes: ['GM_'],
        deprecated: 'warning',
        missingDocs: 'off',
        argumentTypes: 'error',
      },
    );
    assert.deepEqual(effectiveDiagnostics(undefined, undefined), {});
  });
});
