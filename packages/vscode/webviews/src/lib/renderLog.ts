import type { IgorWebviewConfig } from '@local-vscode/shared';
import MagicString from 'magic-string';
import { escapeHtml } from './html.ts';

type LineStyle = NonNullable<IgorWebviewConfig['lines']>[number];

/** A tag around part of a message */
interface Tag {
	start: number;
	end: number;
	open: string;
}

/** Compiled line patterns, or `null` for invalid ones */
const patterns = new Map<string, RegExp | null>();

function compilePattern(line: LineStyle): RegExp | null {
	const flags = line.caseSensitive ? 'd' : 'di';
	const key = `${flags}:${line.pattern}`;
	let pattern = patterns.get(key);
	if (pattern === undefined) {
		try {
			pattern = new RegExp(line.pattern, flags);
		} catch (err) {
			console.error(`Failed create regex for pattern ${line.pattern}`, err);
			pattern = null;
		}
		patterns.set(key, pattern);
	}
	return pattern;
}

/** Stack frames (e.g. `gml_Object_o_thing_Step_0 (line 3)` or `gml_Script_thing:3`), and identifiers */
const linkPattern =
	/\b(?:(?<frame>gml_[A-Za-z]+_[\w@]+)(?:(?: \(line |:)(?<line>\d+)\)?)?|[A-Za-z_]\w*)/g;

/** Logs can be huge (e.g. whole data structures), but only so many links are useful */
const maxLinks = 200;

/** Find everything in a message that can be linked to */
function findLinks(message: string, names: ReadonlySet<string> | undefined): Tag[] {
	const links: Tag[] = [];
	for (const match of message.matchAll(linkPattern)) {
		const { frame, line } = match.groups!;
		if (!frame && !names?.has(match[0])) continue;
		links.push({
			start: match.index,
			end: match.index + match[0].length,
			// (Names only have characters that are safe to use as-is)
			open: `<span role="button" class="asset-link hoverable" data-name="${frame ?? match[0]}" data-line="${line ?? ''}" title="Open in editor">`
		});
		if (links.length >= maxLinks) break;
	}
	return links;
}

/** Split tags wherever any of the others start or end */
function splitTags(tags: Tag[], others: Tag[]): Tag[] {
	return tags.flatMap(({ start, end, open }) => {
		const splits = others.flatMap((t) => [t.start, t.end]).filter((i) => i > start && i < end);
		const edges = [...new Set([start, ...splits, end])].sort((a, b) => a - b);
		return edges.slice(1).map((edge, i) => ({ start: edges[i], end: edge, open }));
	});
}

/**
 * Get the HTML for a log message: the message itself (escaped), with the styles of the first
 * matching line pattern, and links for stack frames and anything in `linkNames`.
 */
export function renderLog(
	message: string,
	lines: LineStyle[] = [],
	linkNames?: ReadonlySet<string>
): string {
	const source = new MagicString(message);

	// Logs can contain anything, so they have to be escaped
	for (const match of message.matchAll(/[&<>"']/g)) {
		source.update(match.index, match.index + 1, escapeHtml(match[0]));
	}

	let base: string | undefined;
	const styles: Tag[] = [];
	for (const line of lines) {
		const match = compilePattern(line)?.exec(message);
		if (!match) continue;
		base = line.base;
		for (const [name, position] of Object.entries(match.indices?.groups ?? {})) {
			// The key can exist without the indices, for conditional groups
			if (!position || position[0] === position[1]) continue;
			const style = line.styles?.[name];
			if (!style) continue;
			const [start, end] = position;
			styles.push({ start, end, open: `<span style="${escapeHtml(style)}">` });
		}
		break; // Only use the first match!
	}

	// From the inside out, so that the tags are nested properly. Links don't
	// necessarily line up with the styled groups, so they go inside of those.
	const links = splitTags(findLinks(message, linkNames), styles);
	styles.sort((a, b) => a.end - a.start - (b.end - b.start));
	for (const { start, end, open } of [...links, ...styles]) {
		source.prependRight(start, open);
		source.appendLeft(end, '</span>');
	}
	if (base) {
		source.prepend(`<span style="${escapeHtml(base)}">`);
		source.append('</span>');
	}
	return source.toString();
}
