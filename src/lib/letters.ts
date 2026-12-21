/**
 * Letters (letters.md), the parts shared by the server, the pages and the tests: the fixed merge fields,
 * merging, the household greeting, the body's few formatting rules, and where the address sits for a
 * #10 window envelope. Safe to import on the client.
 *
 * A body is plain text: a blank line starts a new paragraph, a single line break stays a line break, and
 * **two asterisks** around words make them bold. Merge fields are written {first_name}. Only the fields
 * below exist; anything else in braces is an error in the editor, so it never reaches paper.
 */

export interface MergeField {
	key: string;
	label: string;
	/** Fictional sample for the template editor's preview. */
	sample: string;
	/** Filled in once for the whole batch when the letters are made (not stored per person). */
	event?: boolean;
	/** Comes from an area the sender may not see: printed blank for them, and the preview says so. */
	area?: 'sundaySchool';
}

export const MERGE_FIELDS: MergeField[] = [
	{ key: 'first_name', label: 'First name', sample: 'Caleb' },
	{ key: 'last_name', label: 'Last name', sample: 'Demoford' },
	{ key: 'full_name', label: 'Full name', sample: 'Caleb Demoford' },
	{ key: 'household_greeting', label: 'Household greeting ("Dear Caleb and Martha")', sample: 'Dear Caleb and Martha' },
	{ key: 'family_name', label: 'Family name ("The Demoford Family")', sample: 'The Demoford Family' },
	{ key: 'address_block', label: 'Name and address', sample: 'Caleb and Martha Demoford\n100 Example Street\nAnytown, IN 47000' },
	{ key: 'first_visit_date', label: 'First visit date', sample: 'December 14, 2026' },
	{ key: 'last_attended', label: 'Last attended (class roll)', sample: 'November 2, 2026', area: 'sundaySchool' },
	{ key: 'class_name', label: 'Sunday school class', sample: 'Adult Bible class', area: 'sundaySchool' },
	{ key: 'church_name', label: 'Church name', sample: 'Maranatha Baptist Church' },
	{ key: 'pastor_name', label: "Pastor's name", sample: 'Pastor John Sample' },
	{ key: 'service_times', label: 'Service times', sample: 'Sunday school 9:45 am\nSunday morning 11:00 am\nSunday evening 6:00 pm\nWednesday evening 7:00 pm' },
	{ key: 'today', label: "Today's date", sample: 'December 21, 2026' },
	{ key: 'note', label: 'Personal note (typed when the letter is made)', sample: 'We enjoyed meeting your boys in junior church.' },
	{ key: 'event_name', label: 'Event name', sample: 'Fall revival meetings', event: true },
	{ key: 'event_date', label: 'Event date', sample: 'Sunday, March 7', event: true },
	{ key: 'event_time', label: 'Event time', sample: '6:00 pm', event: true },
	{ key: 'event_place', label: 'Event place', sample: 'In the church auditorium', event: true }
];

export const FIELD_KEYS = new Set(MERGE_FIELDS.map((f) => f.key));
export const EVENT_KEYS = MERGE_FIELDS.filter((f) => f.event).map((f) => f.key);
/** Filled in at print time, so a draft keeps them as {fields}. */
export const LATE_KEYS = new Set(['note', ...EVENT_KEYS]);

const BRACES = /\{([^{}\n]*)\}/g;

/** Every {field} a text uses, known or not, once each in order. */
export function fieldsIn(text: string): string[] {
	return [...new Set([...text.matchAll(BRACES)].map((m) => m[1]))];
}

/** Fields the text uses that don't exist ("{First Name}", "{nme}"), as written. */
export function unknownFields(text: string): string[] {
	return fieldsIn(text).filter((k) => !FIELD_KEYS.has(k));
}

/** The error the editor shows for unknown fields, or null when every field is known. */
export function fieldError(text: string): string | null {
	const bad = unknownFields(text);
	if (!bad.length) return null;
	return `${bad.map((b) => `{${b}}`).join(', ')} ${bad.length === 1 ? 'is not a merge field' : 'are not merge fields'}. Use Insert a field to add one.`;
}

export const usesEvent = (text: string) => fieldsIn(text).some((k) => EVENT_KEYS.includes(k));

/**
 * Puts values in for {fields}. Fields in keep stay as written; a field with no value prints blank, and a
 * line that held only such a field goes away (no empty line where the service times would be).
 */
export function merge(text: string, values: Record<string, string>, keep: Set<string> = new Set()): string {
	const fill = (line: string) => line.replace(BRACES, (all, k: string) => (keep.has(k) ? all : FIELD_KEYS.has(k) ? (values[k] ?? '') : all));
	return text
		.split('\n')
		.filter((line) => {
			const only = /^\s*\{([^{}\n]*)\}\s*$/.exec(line);
			return !(only && FIELD_KEYS.has(only[1]) && !keep.has(only[1]) && !(values[only[1]] ?? '').trim());
		})
		.map(fill)
		.join('\n');
}

/**
 * The other way: one person's values back into {fields}, for "Save as a new template" from a letter that
 * was already filled in. Longest values first; values under 3 characters are left alone.
 */
export function unmerge(text: string, values: Record<string, string>): string {
	const pairs = Object.entries(values)
		.filter(([k, v]) => FIELD_KEYS.has(k) && v.trim().length >= 3)
		.sort((x, y) => y[1].length - x[1].length);
	let out = text;
	for (const [k, v] of pairs) out = out.split(v).join(`{${k}}`);
	return out;
}

// ---------------------------------------------------------------------------
// Greetings and names
// ---------------------------------------------------------------------------

export interface GreetPerson {
	firstName: string;
	preferredName?: string | null;
	lastName: string;
	/** head | spouse | child | other */
	role: string;
	age: number | null;
}

const first = (p: GreetPerson) => p.preferredName || p.firstName;
const isChild = (p: GreetPerson) => p.role === 'child' || (p.age !== null && p.age < 18);
const ORDER: Record<string, number> = { head: 0, spouse: 1, other: 2, child: 3 };

/** "Caleb", "Caleb and Martha", "Caleb, Martha and Ruth". */
export function andList(names: string[]): string {
	if (names.length <= 1) return names[0] ?? '';
	return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/**
 * Who a household letter greets: its adults (head first, then spouse), never the children by name. A
 * household of only children (or no one marked an adult) greets everyone given.
 */
export function greeted<T extends GreetPerson>(people: T[]): T[] {
	const sorted = [...people].sort((a, b) => (ORDER[a.role] ?? 2) - (ORDER[b.role] ?? 2));
	const adults = sorted.filter((p) => !isChild(p));
	return adults.length ? adults : sorted;
}

/** "Dear Caleb and Martha" for a couple, "Dear Ruth" for one adult or a single parent with children. */
export function householdGreeting(people: GreetPerson[]): string {
	const g = greeted(people);
	return g.length ? `Dear ${andList(g.map(first))}` : 'Dear Friend';
}

/** The name line on the envelope: "Caleb and Martha Demoford", "Ruth Demoford", or the family name. */
export function addressee(people: GreetPerson[], familyName: string): string {
	const g = greeted(people);
	if (!g.length) return familyName;
	if (people.length > g.length) return familyName;
	if (g.length === 1) return `${first(g[0])} ${g[0].lastName}`;
	const lasts = new Set(g.map((p) => p.lastName));
	if (g.length === 2 && lasts.size === 1) return `${first(g[0])} and ${first(g[1])} ${g[0].lastName}`;
	if (g.length === 2) return `${first(g[0])} ${g[0].lastName} and ${first(g[1])} ${g[1].lastName}`;
	return familyName;
}

// ---------------------------------------------------------------------------
// The body's formatting
// ---------------------------------------------------------------------------

export interface Run {
	text: string;
	bold: boolean;
}
/** A paragraph: its lines, each a list of runs. */
export interface Paragraph {
	lines: Run[][];
}

function runs(line: string): Run[] {
	const parts = line.split('**');
	// An odd number of ** leaves the last one as typed.
	if (parts.length % 2 === 0) parts.splice(-2, 2, parts.at(-2)! + '**' + parts.at(-1)!);
	return parts.map((text, i) => ({ text, bold: i % 2 === 1 })).filter((r) => r.text !== '');
}

/** Paragraphs of a merged body. Paragraphs left empty (a blank {note}) are dropped. */
export function paragraphs(text: string): Paragraph[] {
	return text
		.replace(/\r\n?/g, '\n')
		.split(/\n[ \t]*\n/)
		.map((p) => p.replace(/^\n+|\n+$/g, ''))
		.filter((p) => p.trim() !== '')
		.map((p) => ({ lines: p.split('\n').map((l) => runs(l.replace(/\s+$/, ''))) }));
}

/** About how many lines a body takes, for "this runs past one page" while typing (the preview is exact). */
export function roughLines(text: string, perLine = 82): number {
	return paragraphs(text).reduce((n, p) => n + 1 + p.lines.reduce((m, l) => m + Math.max(1, Math.ceil(l.reduce((c, r) => c + r.text.length, 0) / perLine)), 0), 0);
}

// ---------------------------------------------------------------------------
// The #10 window envelope
// ---------------------------------------------------------------------------

export interface Box {
	left: number;
	top: number;
	width: number;
	height: number;
}

/**
 * A #10 window envelope (9 1/2 by 4 1/8 inches) has its window 4 1/2 by 1 1/8 inches, 7/8 inch from the
 * left and 1/2 inch from the bottom. A US Letter page folded in thirds and resting at the bottom left
 * of the envelope shows this part of the page through it, in inches from the page's top left.
 */
export const WINDOW_10: Box = { left: 0.875, top: 4.125 - 0.5 - 1.125 - (4.125 - 11 / 3), width: 4.5, height: 1.125 };

/** Where letter.typ prints the name and address: inside the window with room to slide. */
export const ADDRESS_BOX: Box = { left: 1.0, top: 2.2, width: 3.25, height: 0.875 };

/** True when the box sits inside the window with at least `margin` inches to spare on every side. */
export function fitsWindow(box: Box, window: Box = WINDOW_10, margin = 1 / 16): boolean {
	return (
		box.left >= window.left + margin &&
		box.top >= window.top + margin &&
		box.left + box.width <= window.left + window.width - margin &&
		box.top + box.height <= window.top + window.height - margin
	);
}

/** Lines of an address block: at most 4 fit the window at letter size. */
export const ADDRESS_MAX_LINES = 4;
