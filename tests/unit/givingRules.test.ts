import { describe, it, expect } from 'vitest';
import { benefitStatus, figuresFor, noncashNote } from '../../src/lib/givingRules';

describe('quid pro quo (IRC 6115, Rev. Proc. 90-12)', () => {
	it('flags a banquet payment over $75 and computes the deductible part', () => {
		const s = benefitStatus(10000, 3000, false, '2026-04-12');
		expect(s).toMatchObject({ disclosure: true, insubstantial: false, deductibleCents: 7000 });
	});

	it('does not flag $75 or less, but still limits the deduction', () => {
		expect(benefitStatus(7500, 2000, false, '2026-04-12')).toMatchObject({ disclosure: false, insubstantial: false, deductibleCents: 5500 });
	});

	it('ignores a benefit worth no more than 2% of the payment (under the cap)', () => {
		expect(benefitStatus(100000, 2000, false, '2026-04-12')).toMatchObject({ insubstantial: true, disclosure: false, deductibleCents: 100000 });
		expect(benefitStatus(100000, 2001, false, '2026-04-12')?.disclosure).toBe(true);
	});

	it('caps the 2% test at the yearly figure', () => {
		// 2% of $10,000 is $200, but the 2026 cap is $139.00.
		expect(benefitStatus(1000000, 13900, false, '2026-04-12')?.insubstantial).toBe(true);
		expect(benefitStatus(1000000, 14000, false, '2026-04-12')?.insubstantial).toBe(false);
	});

	it('ignores a low-cost item with the church logo when the payment meets the minimum', () => {
		expect(benefitStatus(10000, 1200, true, '2026-04-12')?.insubstantial).toBe(true);
		// Below the minimum payment, or a pricier item, it counts.
		expect(benefitStatus(6000, 1200, true, '2026-04-12')?.insubstantial).toBe(false);
		expect(benefitStatus(10000, 1500, true, '2026-04-12')?.insubstantial).toBe(false);
	});

	it('uses each year’s figures, and the latest for a year not yet listed', () => {
		expect(figuresFor(2025).lowCostCents).toBe(1360);
		expect(figuresFor(2026).lowCostCents).toBe(1390);
		expect(figuresFor(2030).year).toBe(2026);
		// $13.70 is insubstantial as a 2026 logo item but not as a 2025 one.
		expect(benefitStatus(10000, 1370, true, '2026-01-04')?.insubstantial).toBe(true);
		expect(benefitStatus(10000, 1370, true, '2025-01-05')?.insubstantial).toBe(false);
	});

	it('returns nothing when nothing was received', () => {
		expect(benefitStatus(10000, null, false, '2026-01-04')).toBeNull();
		expect(benefitStatus(10000, 0, false, '2026-01-04')).toBeNull();
	});
});

describe('noncash notes', () => {
	it('shows Form 8283 over $500 and Section B, Part V and Form 8282 over $5,000', () => {
		expect(noncashNote('under_500')).toBeNull();
		expect(noncashNote(null)).toBeNull();
		expect(noncashNote('500_5000')).toMatch(/Form 8283/);
		expect(noncashNote('500_5000')).not.toMatch(/Section B/);
		const big = noncashNote('over_5000')!;
		expect(big).toMatch(/qualified appraisal/);
		expect(big).toMatch(/Section B, Part V/);
		expect(big).toMatch(/Form 8282/);
	});
});
