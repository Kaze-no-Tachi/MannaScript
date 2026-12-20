/** Display helpers shared by pages. Dates are YYYY-MM-DD strings (no time zone shifts). */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function fmtDate(d: string | null | undefined, fallback = ''): string {
	if (!d) return fallback;
	const [y, m, day] = d.slice(0, 10).split('-').map(Number);
	if (!y || !m || !day) return fallback;
	return `${MONTHS[m - 1]} ${day}, ${y}`;
}

/** "March 3, 1985": for sentences such as a delete confirmation. */
export function fmtDateLong(d: string | null | undefined, fallback = ''): string {
	if (!d) return fallback;
	const [y, m, day] = d.slice(0, 10).split('-').map(Number);
	if (!y || !m || !day) return fallback;
	return `${MONTHS_LONG[m - 1]} ${day}, ${y}`;
}

export function monthName(m: number) {
	return MONTHS_LONG[m - 1] ?? '';
}

export function fmtMoney(cents: number | null | undefined): string {
	const v = (cents ?? 0) / 100;
	return v.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

export function initials(first?: string | null, last?: string | null) {
	return `${(first ?? '').trim().charAt(0)}${(last ?? '').trim().charAt(0)}`.toUpperCase() || '?';
}

export function fmtDateTime(d: string | Date | null | undefined) {
	if (!d) return '';
	const dt = typeof d === 'string' ? new Date(d) : d;
	return dt.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

export function age(birth: string | null | undefined, on = new Date()): number | null {
	if (!birth) return null;
	const [y, m, d] = birth.split('-').map(Number);
	let a = on.getFullYear() - y;
	if (on.getMonth() + 1 < m || (on.getMonth() + 1 === m && on.getDate() < d)) a--;
	return a;
}

/** Typed money ("1,200.50", "$40") to cents. Blank is 0. */
export function toCents(v: string | null | undefined): number {
	return Math.round(Number(String(v ?? '').replace(/[$,\s]/g, '') || 0) * 100);
}

/** Today as YYYY-MM-DD in the browser's time zone. */
export function todayIso(): string {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "Demoford household" becomes "Demoford" in list columns; the household's own page keeps the full name. */
export function householdShort(name: string | null | undefined): string {
	if (!name) return '';
	const short = name.replace(/\s+household$/i, '').trim();
	return short || name;
}
