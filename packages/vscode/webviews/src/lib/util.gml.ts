interface ParsedTraceLocation {
	/** Where the location was, as a position in the text *without* locations */
	position: number;
	text: string;
	kind: 'scripts' | 'objects';
	asset: string;
	event?: string;
	line: number;
}

const tracePattern = /\bgml_(?<type>Object|Script)_(?<name>[a-zA-Z0-9_]+) \(line (?<line>\d+)\)/g;

/** Find the code locations in a message, and get the message without them */
export function extractTraceLocations(message: string) {
	const traces: ParsedTraceLocation[] = [];
	let messageWithoutLocations = '';
	let end = 0;
	for (const match of message.matchAll(tracePattern)) {
		let { type, name, line } = match.groups!;
		let event: string | undefined;
		if (type === 'Object') {
			const parts = name.match(/^(?<name>.+)_(?<event>[A-Za-z]+_[0-9]+)$/);
			if (!parts) {
				console.error(`Failed to parse object name: ${name}`);
				continue;
			}
			name = parts.groups!.name;
			event = parts.groups!.event;
		}
		messageWithoutLocations += message.slice(end, match.index);
		end = match.index + match[0].length;
		traces.push({
			position: messageWithoutLocations.length,
			text: match[0],
			kind: type === 'Object' ? 'objects' : 'scripts',
			asset: name,
			event,
			line: Number(line) || 0
		});
	}
	messageWithoutLocations += message.slice(end);
	return { traces, messageWithoutLocations };
}
