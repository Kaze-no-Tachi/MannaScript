/** Tag names: matched without regard to case or extra spaces; the name is kept as first typed. Client-safe. */

/** The name as it will be shown: trimmed, inner runs of spaces made single. */
export function cleanTagName(name: string): string {
	return name.trim().replace(/^#+/, '').replace(/\s+/g, ' ');
}

/** What two names are compared by. "Shut-In ", "shut-in" and "SHUT-IN" are the same tag. */
export function tagKey(name: string): string {
	return cleanTagName(name).toLowerCase();
}

/** Splits a search box into words and #tags: "#piano smith" is the tag "piano" and the text "smith". */
export function splitTagSearch(q: string | undefined | null): { text: string; tags: string[] } {
	const tags: string[] = [];
	const text = (q ?? '').replace(/#([^\s#,]+)/g, (_, t: string) => {
		tags.push(cleanTagName(t.replace(/_/g, ' ')));
		return ' ';
	});
	return { text: text.replace(/\s+/g, ' ').trim(), tags };
}

/** The tags in a URL parameter: comma separated names. */
export function parseTagParam(v: string | undefined | null): string[] {
	return (v ?? '').split(',').map(cleanTagName).filter(Boolean);
}
