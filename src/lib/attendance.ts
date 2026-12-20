/**
 * Service attendance (head counts): the pure rules behind the count form and the attendance report, so
 * they are unit tested and shared by the server and the browser. Dates are YYYY-MM-DD strings, read as
 * calendar days (no time zone), so week arithmetic never slips a day.
 */

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export interface ServiceLike {
	id: string;
	name: string;
	/** 0 = Sunday ... 6 = Saturday */
	weekday: number;
	/** HH:MM, 24-hour */
	time: string;
	active: boolean;
}

const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');

/** Days since 1970-01-01 for a calendar date. */
export function dayNumber(iso: string): number {
	const [y, m, d] = iso.split('-').map(Number);
	return Math.round(Date.UTC(y, m - 1, d) / DAY);
}

export function fromDayNumber(n: number): string {
	const d = new Date(n * DAY);
	return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function addDays(iso: string, days: number): string {
	return fromDayNumber(dayNumber(iso) + days);
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekdayOf(iso: string): number {
	return (((dayNumber(iso) + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday
}

/** The Sunday that starts the week holding this date (church weeks run Sunday to Saturday). */
export function weekStart(iso: string): string {
	return addDays(iso, -weekdayOf(iso));
}

/**
 * The same week last year: 52 weeks (364 days) back, so it lands on the same weekday. The second Sunday
 * of December 2026 compares with the second Sunday of December 2025, not with whatever weekday the 13th was.
 */
export function sameWeekLastYear(iso: string): string {
	return addDays(iso, -364);
}

/** The most recent Sunday on or before this date. */
export function lastSunday(iso: string): string {
	return weekStart(iso);
}

/** Minutes after midnight for HH:MM. */
export function minutesOf(time: string): number {
	const [h, m] = time.split(':').map(Number);
	return h * 60 + m;
}

/** "10:45 am", "6:00 pm". */
export function fmtTime(time: string): string {
	const [h, m] = time.split(':').map(Number);
	const ap = h < 12 ? 'am' : 'pm';
	const h12 = h % 12 === 0 ? 12 : h % 12;
	return `${h12}:${pad(m)} ${ap}`;
}

/**
 * The service an usher most likely means right now: the active service whose nearest meeting (this week's,
 * last week's or next week's) is closest to now. On Sunday at 11:20 that is Sunday morning; at 6:40 pm,
 * Sunday evening; on Wednesday night, Wednesday evening. Null when there are no active services.
 * `now` is the church's local date and time.
 */
export function nearestService<T extends ServiceLike>(services: T[], now: { date: string; time: string }): T | null {
	const nowMin = dayNumber(now.date) * 1440 + minutesOf(now.time);
	let best: T | null = null;
	let bestGap = Infinity;
	for (const s of services) {
		if (!s.active) continue;
		const thisWeek = dayNumber(addDays(now.date, s.weekday - weekdayOf(now.date))) * 1440 + minutesOf(s.time);
		for (const at of [thisWeek - 7 * 1440, thisWeek, thisWeek + 7 * 1440]) {
			const gap = Math.abs(at - nowMin);
			if (gap < bestGap) {
				best = s;
				bestGap = gap;
			}
		}
	}
	return best;
}

/** The church's local date and time from a Date (the server runs in the church's time zone). */
export function localNow(d = new Date()): { date: string; time: string } {
	return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

export interface Point {
	date: string;
	total: number;
}

/** Rounded to a whole person; null for no numbers. */
export function average(values: number[]): number | null {
	if (!values.length) return null;
	return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
}

export interface ServiceStats {
	/** The latest count on or before asOf. */
	last: Point | null;
	/** The count before that, for "up 6 from the week before". */
	previous: Point | null;
	/** The last four counts on or before asOf (fewer when the service is new). */
	avg4: number | null;
	/** Every count in asOf's calendar year, up to asOf. */
	avgYear: number | null;
	high: Point | null;
	low: Point | null;
	/** The count 52 weeks before the latest one (same weekday), or null when there was none. */
	lastYear: Point | null;
	countsThisYear: number;
}

/**
 * The numbers the report shows for one service. `points` may be in any order and may include later dates
 * (ignored) and earlier years (used only for the same week last year).
 */
export function serviceStats(points: Point[], asOf: string): ServiceStats {
	const upTo = points.filter((p) => p.date <= asOf).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
	const last = upTo.at(-1) ?? null;
	const previous = upTo.at(-2) ?? null;
	const year = asOf.slice(0, 4);
	const thisYear = upTo.filter((p) => p.date.startsWith(year));
	let high: Point | null = null;
	let low: Point | null = null;
	for (const p of thisYear) {
		if (!high || p.total > high.total) high = p;
		if (!low || p.total < low.total) low = p;
	}
	const ly = last ? sameWeekLastYear(last.date) : null;
	return {
		last,
		previous,
		avg4: average(upTo.slice(-4).map((p) => p.total)),
		avgYear: average(thisYear.map((p) => p.total)),
		high,
		low,
		lastYear: ly ? (points.find((p) => p.date === ly) ?? null) : null,
		countsThisYear: thisYear.length
	};
}

export interface MonthRow {
	/** 1 to 12 */
	month: number;
	total: number;
	average: number | null;
	counts: number;
}

/** Month totals and averages for one year (months with no counts are left out). */
export function byMonth(points: Point[], year: number): MonthRow[] {
	const out: MonthRow[] = [];
	for (let m = 1; m <= 12; m++) {
		const key = `${year}-${pad(m)}`;
		const vals = points.filter((p) => p.date.startsWith(key)).map((p) => p.total);
		if (vals.length) out.push({ month: m, total: vals.reduce((a, b) => a + b, 0), average: average(vals), counts: vals.length });
	}
	return out;
}

/** "up 6", "down 4", "the same", for the dashboard line. */
export function changeText(now: number, before: number | null | undefined): string {
	if (before === null || before === undefined) return '';
	const d = now - before;
	return d > 0 ? `up ${d}` : d < 0 ? `down ${-d}` : 'the same';
}

/**
 * A service's short name for "Last Sunday: 142 morning, 87 evening": "Sunday morning" is "morning",
 * "Sunday evening" is "evening"; other names stay as they are.
 */
export function shortServiceName(name: string): string {
	const m = /^Sunday\s+(morning|evening|night|afternoon)$/i.exec(name.trim());
	return m ? m[1].toLowerCase() : name.trim();
}
