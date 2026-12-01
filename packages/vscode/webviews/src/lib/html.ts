const escapes: Record<string, string> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;'
};

/** Make text safe to use in HTML, as content or in a quoted attribute */
export function escapeHtml(text: string): string {
	return text.replace(/[&<>"']/g, (char) => escapes[char]);
}
