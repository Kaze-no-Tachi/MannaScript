/**
 * The arithmetic behind Settings, Storage: what Cloudflare R2 would cost, and how fast storage grows.
 * Pure functions, so they are tested on their own and shared by the page and the nightly job.
 */

/**
 * Cloudflare R2 Standard storage prices, as set on 2026-12-21.
 * Check https://developers.cloudflare.com/r2/pricing/ when they change, and update setOn with them.
 * Storage is billed per GB-month; the first 10 GB-month, 1 million Class A operations (writes, lists) and
 * 10 million Class B operations (reads) each month are free.
 */
export const R2_PRICING = {
	setOn: '2026-12-21',
	freeGBMonth: 10,
	dollarsPerGBMonth: 0.015,
	freeClassA: 1_000_000,
	freeClassB: 10_000_000
} as const;

/** R2 counts storage in decimal gigabytes. */
export const GB = 1_000_000_000;

export interface R2Month {
	gbMonth: number;
	overFree: boolean;
	dollars: number;
}

/** One month of keeping `bytes` in R2: the GB-month, whether it is past the free amount, and the cost. */
export function r2Month(bytes: number): R2Month {
	const gbMonth = Math.max(0, bytes) / GB;
	const over = gbMonth - R2_PRICING.freeGBMonth;
	return { gbMonth, overFree: over > 0, dollars: over > 0 ? over * R2_PRICING.dollarsPerGBMonth : 0 };
}

export interface R2Estimate {
	month: R2Month;
	/** The next 12 months, growing by growthPerMonth each month. */
	yearDollars: number;
	/** The GB-month a year from now. */
	gbMonthInAYear: number;
	/** Past the free amount now, or will be within the year at this rate. */
	leavesFreeTier: boolean;
	/** The month (1 to 12 from now) it first passes the free amount, when it is free now. */
	leavesInMonths: number | null;
}

export function r2Estimate(bytesNow: number, growthPerMonth: number): R2Estimate {
	const month = r2Month(bytesNow);
	let yearDollars = 0;
	let leavesInMonths: number | null = null;
	for (let i = 0; i < 12; i++) {
		const m = r2Month(bytesNow + Math.max(0, growthPerMonth) * i);
		yearDollars += m.dollars;
		if (leavesInMonths === null && !month.overFree && m.overFree) leavesInMonths = i;
	}
	const gbMonthInAYear = r2Month(bytesNow + Math.max(0, growthPerMonth) * 12).gbMonth;
	if (leavesInMonths === null && !month.overFree && gbMonthInAYear > R2_PRICING.freeGBMonth) leavesInMonths = 12;
	return { month, yearDollars, gbMonthInAYear, leavesFreeTier: month.overFree || leavesInMonths !== null, leavesInMonths };
}

/** Average bytes added per month, from the months given (negative months, such as a cleanup, count as none). */
export function monthlyGrowth(monthly: number[]): number {
	if (!monthly.length) return 0;
	return monthly.reduce((n, b) => n + Math.max(0, b), 0) / monthly.length;
}

/** Bytes added in the next 12 months at the average rate of the months given. */
export function yearlyProjection(monthly: number[]): number {
	return monthlyGrowth(monthly) * 12;
}

/** 1.4 GB, 820 MB, 12 KB: decimal units, like the R2 bill. */
export function bytesText(n: number): string {
	const v = Math.max(0, n);
	if (v >= GB) return `${(v / GB).toFixed(v >= 10 * GB ? 0 : 1)} GB`;
	if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 10e6 ? 0 : 1)} MB`;
	if (v >= 1e3) return `${Math.round(v / 1e3)} KB`;
	return `${v} bytes`;
}

/** "At this rate: about 1.4 GB more in a year." */
export function projectionText(monthly: number[]): string {
	const year = yearlyProjection(monthly);
	if (year < 1e6) return 'At this rate: almost nothing more in a year.';
	return `At this rate: about ${bytesText(year)} more in a year.`;
}

/** $0.00 style, with cents for small amounts. */
export function dollarsText(d: number): string {
	return `$${d.toFixed(2)}`;
}

/** A price per unit as written on the price list: $0.015, never rounded to cents. */
export function rateText(d: number): string {
	return `$${d}`;
}
