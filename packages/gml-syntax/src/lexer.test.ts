import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lex } from './lexer.ts';
import { isTrivia, type TokenKind } from './tokens.ts';

/** Significant token kinds (excluding the trailing eof) */
function kinds(source: string): TokenKind[] {
  return lex(source)
    .tokens.filter((t) => !isTrivia(t.kind) && t.kind !== 'eof')
    .map((t) => t.kind);
}

/** Every token as `kind:text`, trivia included */
function all(source: string): string[] {
  return lex(source).tokens.map(
    (t) => `${t.kind}:${source.slice(t.start, t.end)}`,
  );
}

describe('Lexer', function () {
  it('is lossless', function () {
    const source =
      '﻿/// @desc Doc\r\nvar a = $"x{b + 1}y"; // hi\n/* multi\nline */ @\'raw\nstring\' \\\n#region R\n#endregion\n\t';
    const { tokens } = lex(source);
    let at = 0;
    for (const token of tokens) {
      assert.equal(token.start, at, 'tokens must be contiguous');
      at = token.end;
    }
    assert.equal(at, source.length);
  });

  it('distinguishes comment kinds', function () {
    assert.deepEqual(
      all('/// doc\n// line\n//// divider\n/** doc */ /* block */').filter(
        (t) => !t.startsWith('newline') && !t.startsWith('whitespace'),
      ),
      [
        'docLineComment:/// doc',
        'lineComment:// line',
        'lineComment://// divider',
        'docBlockComment:/** doc */',
        'blockComment:/* block */',
        'eof:',
      ],
    );
    // `/**/` is an empty block comment, not a doc comment
    assert.deepEqual(kinds('/**/'), []);
    assert.equal(lex('/**/').tokens[0].kind, 'blockComment');
  });

  it('treats an unterminated block comment as a warning', function () {
    const { tokens, diagnostics } = lex('a = 1;\n/* rest of file\nb = 2;');
    assert.equal(tokens.at(-2)!.kind, 'blockComment');
    assert.equal(diagnostics.length, 1);
    assert.equal(diagnostics[0].severity, 'warning');
  });

  it('lexes keywords and keyword aliases', function () {
    assert.deepEqual(kinds('begin end and or xor not mod div'), [
      '{',
      '}',
      '&&',
      '||',
      '^^',
      '!',
      '%',
      'div',
    ]);
    assert.deepEqual(kinds('constructor function new delete'), [
      'constructor',
      'function',
      'new',
      'delete',
    ]);
    // Words containing keywords are identifiers
    assert.deepEqual(kinds('ifx divide endless'), [
      'identifier',
      'identifier',
      'identifier',
    ]);
  });

  it('lexes numeric literals', function () {
    for (const source of [
      '123',
      '1_000',
      '1.5',
      '.5',
      '1.',
      '0xFF',
      '0xff_ff',
      '$FF00AA',
      '0b1010',
      '#FF00AA',
    ]) {
      assert.deepEqual(all(source), [`number:${source}`, 'eof:'], source);
    }
    // A dot followed by an identifier is an accessor
    assert.deepEqual(kinds('1.x'), ['number', '.', 'identifier']);
  });

  it('lexes strings', function () {
    assert.deepEqual(all('"a\\"b"'), ['string:"a\\"b"', 'eof:']);
    assert.deepEqual(all('@"a\nb"'), ['rawString:@"a\nb"', 'eof:']);
    assert.deepEqual(all("@'a\"b'"), ["rawString:@'a\"b'", 'eof:']);
    const unterminated = lex('"abc\nx');
    assert.equal(unterminated.diagnostics[0].code, 'unterminated-string');
    assert.equal(unterminated.tokens[0].end, 4, 'stops at the line break');
  });

  it('lexes template strings, including nested braces', function () {
    assert.deepEqual(kinds('$"a{ {b: 1}.b }c"'), [
      'templateStart',
      'templateText',
      'templateExprStart',
      '{',
      'identifier',
      ':',
      'number',
      '}',
      '.',
      'identifier',
      'templateExprEnd',
      'templateText',
      'templateEnd',
    ]);
    // Nested templates
    assert.deepEqual(kinds('$"{$"{x}"}"'), [
      'templateStart',
      'templateExprStart',
      'templateStart',
      'templateExprStart',
      'identifier',
      'templateExprEnd',
      'templateEnd',
      'templateExprEnd',
      'templateEnd',
    ]);
  });

  it('distinguishes accessors from array literals', function () {
    assert.deepEqual(kinds('a[$ "k"]'), ['identifier', '[$', 'string', ']']);
    assert.deepEqual(kinds('a[? k]'), ['identifier', '[?', 'identifier', ']']);
    assert.deepEqual(kinds('a[| 0]'), ['identifier', '[|', 'number', ']']);
    assert.deepEqual(kinds('a[# 0, 1]'), [
      'identifier',
      '[#',
      'number',
      ',',
      'number',
      ']',
    ]);
    assert.deepEqual(kinds('a[@ 0]'), ['identifier', '[@', 'number', ']']);
    // After an operator, `[` starts an array literal
    assert.deepEqual(kinds('x = [$FF, #00FF00]'), [
      'identifier',
      '=',
      '[',
      'number',
      ',',
      'number',
      ']',
    ]);
    // Accessors can follow calls and other accessors
    assert.deepEqual(kinds('f()[$ k]'), [
      'identifier',
      '(',
      ')',
      '[$',
      'identifier',
      ']',
    ]);
  });

  it('marks the end of macro bodies', function () {
    assert.deepEqual(kinds('#macro A 1 + 2\nb = 3'), [
      '#macro',
      'identifier',
      'number',
      '+',
      'number',
      'macroEnd',
      'identifier',
      '=',
      'number',
    ]);
    // Line continuations extend the macro
    assert.deepEqual(kinds('#macro A 1 + \\\n  2\nb'), [
      '#macro',
      'identifier',
      'number',
      '+',
      'number',
      'macroEnd',
      'identifier',
    ]);
    // A comment does not extend the macro
    assert.deepEqual(kinds('#macro A 1 // note\nb'), [
      '#macro',
      'identifier',
      'number',
      'macroEnd',
      'identifier',
    ]);
    // Config-override syntax
    assert.deepEqual(kinds('#macro Android:AD_ID "x"'), [
      '#macro',
      'identifier',
      ':',
      'identifier',
      'string',
      'macroEnd',
    ]);
  });

  it('treats regions and other line-start directives as trivia', function () {
    const source = '#region Name here\n#define legacy\n  #export A, B\n';
    assert.deepEqual(kinds(source), []);
    assert.deepEqual(
      lex(source)
        .tokens.filter((t) => t.kind !== 'newline' && t.kind !== 'eof')
        .map((t) => t.kind),
      ['region', 'directive', 'whitespace', 'directive'],
    );
    // A `#` elsewhere is unexpected
    assert.equal(lex('a = #nope').diagnostics[0].code, 'unexpected-character');
  });

  it('reports numbers followed directly by letters or digits', function () {
    const cases: [source: string, literal: string, suggestion?: string][] = [
      ['#macro X 1e30', '1e30', 'power(10, 30)'],
      ['x = 2.5E-3;', '2.5E-3', '2.5 * power(10, -3)'],
      ['x = 1e+3;', '1e+3', 'power(10, 3)'],
      ['x = .5e2;', '.5e2', '.5 * power(10, 2)'],
      ['x = 2px;', '2px'],
      ['x = 0b102;', '0b102'],
      ['x = $FFg;', '$FFg'],
    ];
    for (const [source, literal, suggestion] of cases) {
      const { tokens, diagnostics } = lex(source);
      assert.equal(diagnostics.length, 1, source);
      assert.equal(diagnostics[0].code, 'invalid-number', source);
      assert.equal(diagnostics[0].severity, 'error', source);
      const at = source.indexOf(literal);
      assert.deepEqual(
        [diagnostics[0].start, diagnostics[0].end],
        [at, at + literal.length],
        source,
      );
      // The whole literal is one number token, so parsing carries on cleanly
      assert.ok(
        tokens.some(
          (t) =>
            t.kind === 'number' && source.slice(t.start, t.end) === literal,
        ),
        source,
      );
      if (suggestion) {
        assert.match(diagnostics[0].message, /exponent notation/, source);
        assert.ok(diagnostics[0].message.includes(`\`${suggestion}\``), source);
      }
    }
  });

  it('lexes every documented number form as one number token', function () {
    // From the GameMaker manual's Data Types page
    const numbers = [
      '124',
      '45639.566546456',
      '0',
      '.5',
      '5.',
      '100_000_000',
      '3_141.59',
      '$2c8e',
      '0x2c8e',
      '$ffffff',
      '0xFFFFFF',
      '0X1F',
      '#2c8edd',
      '0xDEAD_BEEF',
      '$DEAD_BEEF',
      '0b0010',
      '0B11',
      '0b01101000_01101001',
    ];
    for (const number of numbers) {
      const source = `x = ${number};`;
      assert.deepEqual(lex(source).diagnostics, [], source);
      assert.deepEqual(all(source).slice(4, 5), [`number:${number}`], source);
    }
    // Hex after an accessor or in an array, and member access on numbers
    for (const source of ['x = [$FF, 0];', 'x = a[$ "key"];', 'x = a[1].b;']) {
      assert.deepEqual(lex(source).diagnostics, [], source);
    }
  });

  it('lexes every documented string form', function () {
    // From the GameMaker manual's Strings page
    const strings: [source: string, kind: TokenKind][] = [
      ['"Hello\\"World\\"!"', 'string'],
      ['"a\\\\"', 'string'],
      ['"\\n\\r\\b\\f\\t\\v\\a\\u00e2\\x41\\101"', 'string'],
      ['@"Hello\\World"', 'rawString'],
      ['@"line 1\nline 2"', 'rawString'],
      ['@\'single "quoted"\'', 'rawString'],
    ];
    for (const [string, kind] of strings) {
      const source = `x = ${string};`;
      assert.deepEqual(lex(source).diagnostics, [], source);
      assert.deepEqual(all(source).slice(4, 5), [`${kind}:${string}`], source);
    }
    // Templates, with escaped braces and multi-line expressions
    const template = '$"esc \\{ {a + "}"} {b[$ "k"]}\\n{\nvalid\n}\\nend"';
    assert.deepEqual(lex(`x = ${template};`).diagnostics, []);
    // Single quotes need the @ prefix, and only verbatim strings span lines
    assert.equal(
      lex("x = 'single';").diagnostics[0].code,
      'unexpected-character',
    );
    assert.equal(lex('x = "a\nb";').diagnostics[0].code, 'unterminated-string');
    assert.equal(
      lex('x = $"a\nb";').diagnostics[0].code,
      'unterminated-template',
    );
  });

  it('merges consecutive unknown characters into one diagnostic', function () {
    const { tokens, diagnostics } = lex('a = €€€;');
    assert.equal(diagnostics.length, 1);
    assert.equal(tokens.filter((t) => t.kind === 'unknown').length, 1);
  });
});
