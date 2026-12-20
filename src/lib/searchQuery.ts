/** Global search's query parsing, shared by the server and the search panel. No database here. */

export interface ParsedQuery {
	/** Lower-cased, accents removed, spaces collapsed. */
	text: string;
	/** "first last" or "last, first", when the query has two parts. */
	first: string | null;
	last: string | null;
	/** Digits only, for phones (3 or more). */
	digits: string;
	/** An envelope number: "231" or "#231". */
	envelope: string | null;
}

/** Folds case and accents the way the database's f_unaccent(lower()) does, for the parts we compare. */
export function fold(s: string) {
	return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function parseQuery(raw: string): ParsedQuery {
	const trimmed = raw.trim().replace(/\s+/g, ' ');
	const text = fold(trimmed);
	let first: string | null = null;
	let last: string | null = null;
	const comma = text.match(/^([^,]+),\s*(.+)$/);
	if (comma) {
		last = comma[1].trim();
		first = comma[2].trim();
	} else if (text.includes(' ')) {
		const i = text.indexOf(' ');
		first = text.slice(0, i);
		last = text.slice(i + 1);
	}
	const digits = trimmed.replace(/\D/g, '');
	const env = trimmed.match(/^#?\s*(\d{1,6})$/);
	return { text, first, last, digits: digits.length >= 3 ? digits : '', envelope: env ? env[1] : null };
}
