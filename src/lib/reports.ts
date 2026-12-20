/**
 * Reports (reports.md): the one shape every report returns, standard or custom, and the date ranges they
 * run over. Safe on the client. The server builds a ReportResult; the same result is shown on screen
 * (ReportView), saved as CSV and printed as a branded PDF (src/lib/server/reports/output.ts), and returned
 * by MCP's run_report. Nothing here reads data: permissions are the server's job, column by column.
 */
import type { Permission } from './permissions';

/** How a column's values are shown, sorted, totaled and written to CSV. Money is integer cents. */
export type ColumnType = 'text' | 'name' | 'int' | 'cents' | 'date' | 'month' | 'percent' | 'days';

export interface ReportColumn {
	key: string;
	label: string;
	type: ColumnType;
	/** Holds giving amounts or who gave: dropped for anyone without giving.view, and audited when run. */
	giving?: boolean;
	/** Any other permission the column needs (spiritual.view for salvation and baptism dates). */
	needs?: Permission[];
	/** The row field holding a link for this cell (a person's page, their Edit page). */
	hrefKey?: string;
	/** Add up this column in the totals row (int, cents, days). */
	total?: boolean;
}

export type Cell = string | number | null;
export type ReportRow = Record<string, Cell>;

export interface ReportGroup {
	/** The group's value as shown ("Active members", "General fund", "March 2026"). */
	label: string;
	rows: ReportRow[];
	/** Sums of the columns marked total, for this group. */
	totals: Record<string, number>;
}

/** A simple line or bar chart where a trend matters. Drawn by chartSvg (src/lib/reportChart.ts). */
export interface ReportChart {
	kind: 'line' | 'bar';
	title: string;
	/** One label per point along the bottom ("Jan", "Feb", or week dates). */
	labels: string[];
	/** At most two series: this range and the same range last year. */
	series: { label: string; values: (number | null)[] }[];
	/** cents shows dollars on the axis. */
	valueType?: 'int' | 'cents';
}

export interface ReportResult {
	/** A standard report's id ("roll", "visitor-funnel") or a custom report's uuid. */
	id: string;
	title: string;
	/** One line under the title: what it covers. */
	subtitle?: string;
	/** A sentence shown above the table ("For pastoral care, not collections."). */
	note?: string;
	range: DateRange | null;
	columns: ReportColumn[];
	/** Every row, in the report's order. With groups, the same rows group by group. */
	rows: ReportRow[];
	groups?: ReportGroup[];
	/** Sums of the columns marked total, over every row. */
	totals?: Record<string, number>;
	/** Columns left out because the person running it can't see them, and why. */
	hidden?: { count: number; reason: string };
	charts?: ReportChart[];
	/** True when the columns include giving: running it is audited. */
	giving?: boolean;
}

// ---------------------------------------------------------------------------
// Date ranges
// ---------------------------------------------------------------------------

export const RANGE_PRESETS = ['this_year', 'last_year', 'last_12_months', 'last_90_days', 'custom'] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

export const RANGE_LABEL: Record<RangePreset, string> = {
	this_year: 'This year',
	last_year: 'Last year',
	last_12_months: 'Last 12 months',
	last_90_days: 'Last 90 days',
	custom: 'Custom range'
};

/** Inclusive ISO dates. A preset moves with time: "This year" in a saved report is always this year. */
export interface DateRange {
	preset: RangePreset;
	from: string;
	to: string;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function shift(iso: string, days: number) {
	const d = new Date(`${iso}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}
function shiftYears(iso: string, years: number) {
	const [y, m, d] = iso.split('-').map(Number);
	// Feb 29 moves to Feb 28 in a year without one.
	const last = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
	return `${y + years}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** The dates a preset covers on `today` (the church's local date). Custom needs from and to. */
export function resolveRange(preset: RangePreset, today: string, custom?: { from?: string | null; to?: string | null }): DateRange {
	const y = Number(today.slice(0, 4));
	switch (preset) {
		case 'this_year':
			return { preset, from: `${y}-01-01`, to: `${y}-12-31` };
		case 'last_year':
			return { preset, from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
		case 'last_12_months':
			return { preset, from: shift(shiftYears(today, -1), 1), to: today };
		case 'last_90_days':
			return { preset, from: shift(today, -89), to: today };
		case 'custom': {
			const from = custom?.from && ISO.test(custom.from) ? custom.from : `${y}-01-01`;
			const to = custom?.to && ISO.test(custom.to) ? custom.to : today;
			return from <= to ? { preset, from, to } : { preset, from: to, to: from };
		}
	}
}

/** The range from URL parameters (?range=last_year, or ?range=custom&from=...&to=...). */
export function rangeFromParams(params: URLSearchParams, today: string, fallback: RangePreset = 'this_year'): DateRange {
	const p = params.get('range') as RangePreset | null;
	const preset = p && (RANGE_PRESETS as readonly string[]).includes(p) ? p : fallback;
	return resolveRange(preset, today, { from: params.get('from'), to: params.get('to') });
}

/** The same range one year earlier, for "last year beside this year". */
export function yearBefore(r: DateRange): DateRange {
	return { preset: 'custom', from: shiftYears(r.from, -1), to: shiftYears(r.to, -1) };
}

/** "January 1 to December 31, 2026", "March 3, 2025 to March 2, 2026". */
export function rangeText(r: DateRange): string {
	const f = (iso: string, year: boolean) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
	const sameYear = r.from.slice(0, 4) === r.to.slice(0, 4);
	return `${f(r.from, !sameYear)} to ${f(r.to, true)}`;
}

/** Each month (YYYY-MM) the range touches, in order. */
export function monthsIn(r: DateRange): string[] {
	const out: string[] = [];
	let [y, m] = r.from.split('-').map(Number);
	const [ty, tm] = r.to.split('-').map(Number);
	while (y < ty || (y === ty && m <= tm)) {
		out.push(`${y}-${String(m).padStart(2, '0')}`);
		m++;
		if (m > 12) {
			m = 1;
			y++;
		}
	}
	return out;
}

// ---------------------------------------------------------------------------
// Cells
// ---------------------------------------------------------------------------

const money = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** A cell as text, for the screen and the PDF. CSV writes raw numbers instead (see csvValue). */
export function cellText(type: ColumnType, v: Cell | undefined): string {
	if (v === null || v === undefined || v === '') return '';
	switch (type) {
		case 'cents':
			return money(Number(v));
		case 'int':
		case 'days':
			return Number(v).toLocaleString('en-US');
		case 'percent':
			return `${Math.round(Number(v))}%`;
		case 'date':
			return new Date(`${String(v).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
		case 'month': {
			const [y, m] = String(v).split('-').map(Number);
			return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
		}
		default:
			return String(v);
	}
}

/** A cell for CSV: dollars as a plain number (12.50), dates as ISO, everything else as shown. */
export function csvValue(type: ColumnType, v: Cell | undefined): string {
	if (v === null || v === undefined) return '';
	if (type === 'cents') return (Number(v) / 100).toFixed(2);
	if (type === 'int' || type === 'days' || type === 'date' || type === 'month') return String(v);
	if (type === 'percent') return String(Math.round(Number(v)));
	return String(v);
}

/** Sums of the columns marked total. */
export function totalsOf(columns: ReportColumn[], rows: ReportRow[]): Record<string, number> {
	const t: Record<string, number> = {};
	for (const c of columns) if (c.total) t[c.key] = rows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0);
	return t;
}

/** The median of some numbers (null for none), for "median days between steps". */
export function median(xs: number[]): number | null {
	if (!xs.length) return null;
	const s = [...xs].sort((a, b) => a - b);
	const mid = Math.floor(s.length / 2);
	return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}
