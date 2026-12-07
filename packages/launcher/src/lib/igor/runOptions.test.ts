import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isLauncherError } from '../errors.ts';
import { parseIgorRunOptions } from './runOptions.ts';

function invalidOption(fn: () => unknown, option: string) {
  assert.throws(fn, (err) => {
    assert.ok(isLauncherError(err, 'INVALID_OPTION'));
    assert.equal(err.data.option, option);
    return true;
  });
}

describe('Igor run options', () => {
  it('leaves out options that are not given', () => {
    assert.deepEqual(parseIgorRunOptions({}), {});
  });

  it('converts valid values', () => {
    assert.deepEqual(
      parseIgorRunOptions({
        target: 'linux',
        compiler: 'YYC',
        config: 'Release',
        runtime: '2026.100.0.1133',
        timeout: '2.5',
      }),
      {
        target: 'linux',
        compiler: 'yyc',
        config: 'Release',
        runtime: '2026.100.0.1133',
        gameTimeoutMs: 2500,
      },
    );
  });

  it('rejects invalid values', () => {
    invalidOption(() => parseIgorRunOptions({ target: 'gameboy' }), 'target');
    invalidOption(() => parseIgorRunOptions({ compiler: 'gcc' }), 'compiler');
    invalidOption(() => parseIgorRunOptions({ timeout: 'soon' }), 'timeout');
    invalidOption(() => parseIgorRunOptions({ timeout: '0' }), 'timeout');
    invalidOption(() => parseIgorRunOptions({ config: '' }), 'config');
  });

  it("rejects commands the target doesn't have", () => {
    assert.doesNotThrow(() => parseIgorRunOptions({ target: 'linux' }, 'Run'));
    assert.throws(
      () => parseIgorRunOptions({ target: 'tests' }, 'Run'),
      (err) => isLauncherError(err, 'IGOR_COMMAND_UNSUPPORTED'),
    );
  });
});
