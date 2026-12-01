import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderLog } from './renderLog.ts';
import { markSearchResults } from './search.ts';

const link = (text: string) =>
	new RegExp(`<span role="button"[^>]*>${text.replace(/[()]/g, '\\$&')}</span>`, 'g');
const trace = (n: number) => `gml_Script_scr_${n} (line ${n})`;

describe('renderLog', () => {
	it('escapes HTML', () => {
		assert.equal(
			renderLog('<img src=x onerror="a">&'),
			'&lt;img src=x onerror=&quot;a&quot;&gt;&amp;'
		);
		assert.equal(renderLog(''), '');
	});

	it('styles matched groups, around escaped text', () => {
		assert.equal(
			renderLog('a <b> c', [
				{ pattern: '(?<tag><b>)', base: 'x', styles: { tag: 'font-family: "y"' } }
			]),
			'<span style="x">a <span style="font-family: &quot;y&quot;">&lt;b&gt;</span> c</span>'
		);
	});

	it('ignores invalid patterns, and uses case sensitivity per pattern', () => {
		assert.equal(
			renderLog('a', [{ pattern: '(' }, { pattern: 'A', base: 'x' }]),
			'<span style="x">a</span>'
		);
		assert.equal(renderLog('a', [{ pattern: 'A', base: 'x', caseSensitive: true }]), 'a');
	});

	it('links code locations, in place', () => {
		const html = renderLog(`<1> ${trace(1)} then ${trace(22)} end`);
		assert.match(html, /data-type="scripts" data-asset="scr_1" data-event="" data-line="1"/);
		assert.equal(
			html.replace(link(trace(1)), 'ONE').replace(link(trace(22)), 'TWO'),
			'&lt;1&gt; ONE then TWO end'
		);
		assert.match(
			renderLog('gml_Object_ob_a_Create_0 (line 3)'),
			/data-type="objects" data-asset="ob_a" data-event="Create_0" data-line="3"/
		);
	});
});

describe('markSearchResults', () => {
	it('marks and escapes', () => {
		assert.equal(
			markSearchResults('<a> & <a>', '<a>'),
			'<mark class="search-result">&lt;a&gt;</mark> &amp; <mark class="search-result">&lt;a&gt;</mark>'
		);
		assert.equal(markSearchResults('<a>', 'z'), '&lt;a&gt;');
	});

	it('marks adjacent matches, and skips empty ones', () => {
		assert.equal(markSearchResults('aa', 'a').match(/<mark /g)?.length, 2);
		assert.equal(markSearchResults('ab', 'b*', { asRegex: true }).match(/<mark /g)?.length, 1);
	});
});
