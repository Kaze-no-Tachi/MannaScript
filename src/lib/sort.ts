/**
 * Table sorting: how two cell values compare. Pure, so it is unit tested and shared by every table
 * (see tableSort.svelte.ts and SortTh.svelte).
 *
 * - text: case and accents ignored, numbers inside text compared as numbers ("Envelope 9" before "Envelope 10").
 * - name: shown "First Last", sorted "Last First" (or give [last, first]).
 * - date: ISO dates or date-times, or Date; compared as dates.
 * - number: money in cents, counts.
 * - status: church order (Member, Non-resident, Attender, Visitor, Prospect, Former, Deceased).
 *
 * Blanks (null, undefined, '') always sort last, ascending or descending. Ties keep the table's default order.
 */
export type SortType = 'text' | 'name' | 'date' | 'number' | 'status';
export type SortDir = 'asc' | 'desc';
export type SortValue = string | number | Date | null | undefined | readonly [string | null | undefined, string | null | undefined];

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Church order for statuses, by key or label. */
const STATUS_ORDER = [
	['member', 'member'],
	['non_resident_member', 'non-resident', 'non-resident member', 'nonresident'],
	['attender', 'attender'],
	['visitor', 'visitor'],
	['prospect', 'prospect'],
	['former_member', 'former', 'former member'],
	['deceased', 'deceased']
];
export function statusRank(s: string): number {
	const k = s.trim().toLowerCase();
	const i = STATUS_ORDER.findIndex((names) => names.includes(k));
	return i < 0 ? STATUS_ORDER.length : i;
}

/** "Zipporah Lookalike" sorts as "Lookalike Zipporah"; "Mary Ann de la Cruz" as "de la Cruz Mary Ann" is beyond us: last word first. */
export function lastFirst(name: string): string {
	const parts = name.trim().split(/\s+/);
	if (parts.length < 2) return name.trim();
	return `${parts[parts.length - 1]} ${parts.slice(0, -1).join(' ')}`;
}

export function isBlank(v: SortValue): boolean {
	if (v === null || v === undefined) return true;
	if (typeof v === 'string') return v.trim() === '';
	if (typeof v === 'number') return Number.isNaN(v);
	if (v instanceof Date) return Number.isNaN(v.getTime());
	return isBlank(v[0] ?? null) && isBlank(v[1] ?? null);
}

function asTime(v: SortValue): number {
	if (v instanceof Date) return v.getTime();
	if (typeof v === 'number') return v;
	const s = String(v);
	// A bare ISO date compares as that day, whatever the time zone.
	const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(s + 'T00:00:00Z') : Date.parse(s);
	return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
}

function asNumber(v: SortValue): number {
	if (typeof v === 'number') return v;
	const n = Number(String(v).replace(/[^0-9.-]/g, ''));
	return Number.isNaN(n) ? 0 : n;
}

function asName(v: SortValue): string {
	if (Array.isArray(v)) return `${v[0] ?? ''} ${v[1] ?? ''}`.trim();
	return lastFirst(String(v));
}

/** Compares two non-blank values of one type, ascending. */
export function compareValues(a: SortValue, b: SortValue, type: SortType): number {
	switch (type) {
		case 'number':
			return asNumber(a) - asNumber(b);
		case 'date':
			return asTime(a) - asTime(b);
		case 'status':
			return statusRank(String(a)) - statusRank(String(b)) || collator.compare(String(a), String(b));
		case 'name':
			return collator.compare(asName(a), asName(b));
		default:
			return collator.compare(String(a), String(b));
	}
}

/**
 * Sorts rows by one value, stably: ties keep the order the rows came in (the table's default order), and
 * blanks go last in both directions. Returns a new array.
 */
export function sortRows<T>(rows: readonly T[], get: (row: T) => SortValue, type: SortType, dir: SortDir): T[] {
	const sign = dir === 'desc' ? -1 : 1;
	return rows
		.map((row, i) => ({ row, i, v: get(row) }))
		.sort((x, y) => {
			const bx = isBlank(x.v);
			const by = isBlank(y.v);
			if (bx || by) return bx === by ? x.i - y.i : bx ? 1 : -1;
			return sign * compareValues(x.v, y.v, type) || x.i - y.i;
		})
		.map((x) => x.row);
}
