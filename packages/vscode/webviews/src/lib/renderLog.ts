import type { IgorWebviewConfig } from '@local-vscode/shared';
import MagicString from 'magic-string';
import { escapeHtml } from './html.ts';
import { extractTraceLocations } from './util.gml.ts';

type LineStyle = NonNullable<IgorWebviewConfig['lines']>[number];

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

/**
 * Get the HTML for a log message: the message itself (escaped), with
 * links for its code locations and the styles of the first matching line pattern.
 */
export function renderLog(message: string, lines: LineStyle[] = []): string {
	const { traces, messageWithoutLocations: text } = extractTraceLocations(message);
	const source = new MagicString(text);

	// Logs can contain anything, so they have to be escaped
	for (const match of text.matchAll(/[&<>"']/g)) {
		source.update(match.index, match.index + 1, escapeHtml(match[0]));
	}

	for (const line of lines) {
		const match = compilePattern(line)?.exec(text);
		if (!match) continue;
		if (line.base) {
			source.prepend(`<span style="${escapeHtml(line.base)}">`);
			source.append('</span>');
		}
		for (const [name, position] of Object.entries(match.indices?.groups ?? {})) {
			if (!position) continue; // The key can exist without the indices, for conditional groups
			const style = line.styles?.[name];
			if (!style) continue;
			source.prependRight(position[0], `<span style="${escapeHtml(style)}">`);
			source.appendLeft(position[1], '</span>');
		}
		break; // Only use the first match!
	}

	// Add the links back. (Their parts are all from `\w`-only patterns, so are safe as-is.)
	for (const { position, kind, asset, event, line, text } of traces) {
		source.appendLeft(
			position,
			`<span role="button" class="asset-link hoverable" data-type="${kind}" data-asset="${asset}" data-event="${event || ''}" data-line="${line}" title="Open in editor">${text}</span>`
		);
	}
	return source.toString();
}
