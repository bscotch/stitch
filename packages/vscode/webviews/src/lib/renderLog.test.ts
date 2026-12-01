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

	it('links known names, in place', () => {
		const names = new Set(['o_a', 'Foo']);
		const html = renderLog('o_a|1| <new Foo> for o_a_b, "Foo.x" Struct.Foo xFoo', [], names);
		assert.equal(
			html.replace(link('o_a'), 'A').replace(link('Foo'), 'F'),
			'A|1| &lt;new F&gt; for o_a_b, &quot;F.x&quot; Struct.F xFoo'
		);
		assert.match(html, /data-name="o_a" data-line=""/);
		assert.equal(renderLog('o_a'), 'o_a');
	});

	it('links stack frames, in place', () => {
		const html = renderLog(`<1> ${trace(1)} then ${trace(22)} end`);
		assert.match(html, /data-name="gml_Script_scr_1" data-line="1"/);
		assert.equal(
			html.replace(link(trace(1)), 'ONE').replace(link(trace(22)), 'TWO'),
			'&lt;1&gt; ONE then TWO end'
		);
		const frames: [text: string, name: string, line: string][] = [
			['gml_Object_ob_a_Create_0 (line 3)', 'gml_Object_ob_a_Create_0', '3'],
			['gml_Object_ob_a_Create_0:3', 'gml_Object_ob_a_Create_0', '3'],
			['gml_Script_anon@1@Foo@scr:26', 'gml_Script_anon@1@Foo@scr', '26'],
			['gml_Room_rm_a_Create', 'gml_Room_rm_a_Create', '']
		];
		for (const [text, name, line] of frames) {
			const html = renderLog(`${text}|o_a`);
			assert.ok(html.includes(`data-name="${name}" data-line="${line}"`), html);
			assert.equal(html.replace(link(text), 'X'), 'X|o_a');
		}
	});

	it('links inside of, across, and around styles', () => {
		const names = new Set(['o_abc']);
		const render = (text: string, pattern: string) =>
			renderLog(text, [{ pattern, styles: { x: 'X', y: 'Y' } }], names)
				.replace(/<span role[^>]*>/g, '[')
				.replace(/<span style="(.)">/g, '<$1>')
				.replaceAll('</span>', '/');
		assert.equal(render('o_abc!', '(?<x>(?<y>o_abc)!)'), '<X><Y>[o_abc//!/');
		assert.equal(render('o_abc!', '(?<x>o_)'), '<X>[o_//[abc/!');
		assert.equal(render('- o_abc!', '(?<x>- o_)'), '<X>- [o_//[abc/!');
		assert.equal(render('o_abc!', '_(?<x>b?a?)(?<y>b)'), '[o_/<X>[a//<Y>[b//[c/!');
	});

	it('limits the number of links', () => {
		const html = renderLog('o_a '.repeat(1000), [], new Set(['o_a']));
		assert.equal(html.match(link('o_a'))?.length, 200);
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
