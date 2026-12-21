import { describe, it, expect } from 'vitest';
import { GB, R2_PRICING, bytesText, rateText, monthlyGrowth, projectionText, r2Estimate, r2Month, yearlyProjection } from '../../src/lib/storageEstimate';

describe('the R2 estimate', () => {
	it('keeps the rates in one place, with the date they were set', () => {
		expect(R2_PRICING).toMatchObject({ freeGBMonth: 10, dollarsPerGBMonth: 0.015 });
		expect(R2_PRICING.setOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});

	it('is free under the free 10 GB-month', () => {
		expect(r2Month(4 * GB)).toEqual({ gbMonth: 4, overFree: false, dollars: 0 });
		expect(r2Month(0)).toEqual({ gbMonth: 0, overFree: false, dollars: 0 });
	});

	it('is still free at exactly 10 GB-month', () => {
		expect(r2Month(10 * GB)).toEqual({ gbMonth: 10, overFree: false, dollars: 0 });
	});

	it('charges $0.015 per GB-month above it', () => {
		const m = r2Month(30 * GB);
		expect(m.overFree).toBe(true);
		expect(m.dollars).toBeCloseTo(20 * 0.015, 10);
	});

	it('adds up a year of growth, month by month', () => {
		// 8 GB now, 1 GB more a month: months 0..11 hold 8..19 GB, over the free 10 from month 3 (11 GB).
		const e = r2Estimate(8 * GB, 1 * GB);
		const expected = [11, 12, 13, 14, 15, 16, 17, 18, 19].reduce((n, gb) => n + (gb - 10) * 0.015, 0);
		expect(e.month.overFree).toBe(false);
		expect(e.yearDollars).toBeCloseTo(expected, 10);
		expect(e.leavesFreeTier).toBe(true);
		expect(e.leavesInMonths).toBe(3);
		expect(e.gbMonthInAYear).toBeCloseTo(20, 10);
	});

	it('says when it stays free all year', () => {
		const e = r2Estimate(1 * GB, 0.1 * GB);
		expect(e).toMatchObject({ yearDollars: 0, leavesFreeTier: false, leavesInMonths: null });
	});

	it('says when it is already past the free amount', () => {
		const e = r2Estimate(12 * GB, 0);
		expect(e.month.overFree).toBe(true);
		expect(e.leavesFreeTier).toBe(true);
		expect(e.leavesInMonths).toBeNull();
		expect(e.yearDollars).toBeCloseTo(12 * 2 * 0.015, 10);
	});

	it('ignores shrinking (a negative growth rate)', () => {
		expect(r2Estimate(5 * GB, -1 * GB).gbMonthInAYear).toBe(5);
	});
});

describe('the yearly projection', () => {
	it('is the average month times twelve', () => {
		const months = [100e6, 200e6, 0, 300e6, 100e6, 500e6];
		expect(monthlyGrowth(months)).toBeCloseTo(200e6, 6);
		expect(yearlyProjection(months)).toBeCloseTo(2.4e9, 3);
		expect(projectionText(months)).toBe('At this rate: about 2.4 GB more in a year.');
	});

	it('counts a month that shrank as no growth', () => {
		expect(yearlyProjection([-500e6, 100e6])).toBeCloseTo(600e6, 3);
	});

	it('says almost nothing when there is no growth', () => {
		expect(yearlyProjection([])).toBe(0);
		expect(projectionText([0, 0, 0])).toBe('At this rate: almost nothing more in a year.');
	});

	it('writes sizes in decimal units, like the bill', () => {
		expect(bytesText(1_400_000_000)).toBe('1.4 GB');
		expect(bytesText(25_000_000_000)).toBe('25 GB');
		expect(bytesText(820_000_000)).toBe('820 MB');
		expect(bytesText(2_500_000)).toBe('2.5 MB');
		expect(bytesText(12_000)).toBe('12 KB');
		expect(bytesText(12)).toBe('12 bytes');
	});

	it('writes the rate as priced, not rounded to cents', () => {
		expect(rateText(R2_PRICING.dollarsPerGBMonth)).toBe('$0.015');
	});
});
