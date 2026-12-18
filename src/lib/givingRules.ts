/**
 * Tax rules for gifts that the giving screens and statements share (no server imports).
 *
 * - Noncash gifts: the church describes the item and assigns no value (IRC 170(f)(8)(B);
 *   Treas. Reg. 1.170A-13(f)). The donor's own estimate, as a range, only decides which note to show.
 * - Quid pro quo (IRC 6115): a payment over $75 that is partly a gift and partly for goods or services
 *   needs a written disclosure of the deductible part, unless the benefit is insubstantial under
 *   Rev. Proc. 90-12 (figures adjusted yearly). Intangible religious benefits never count.
 */

export const NONCASH_ESTIMATES = ['under_500', '500_5000', 'over_5000'] as const;
export type NoncashEstimate = (typeof NONCASH_ESTIMATES)[number];

export const NONCASH_ESTIMATE_LABEL: Record<NoncashEstimate, string> = {
	under_500: 'Under $500',
	'500_5000': '$500 to $5,000',
	over_5000: 'Over $5,000'
};

/** The note for a noncash gift, by the donor's estimate. Null when no form is involved. */
export function noncashNote(estimate: string | null | undefined): string | null {
	if (estimate === '500_5000')
		return 'The donor files Form 8283 (Section A) with their return when their noncash gifts for the year total over $500. The church does not sign Section A.';
	if (estimate === 'over_5000')
		return 'The donor generally needs a qualified appraisal and files Form 8283 Section B. The church signs the Donee Acknowledgment (Section B, Part V). If the church sells or gives away the item within three years, it files Form 8282 within 125 days.';
	return null;
}

/**
 * Insubstantial benefit figures by year (Rev. Proc. 90-12 as adjusted each year).
 * 2025: Rev. Proc. 2024-40. 2026: Rev. Proc. 2025-32 ($13.90 confirmed; the other two to confirm, see OPEN-ITEMS).
 * Add each new year when its revenue procedure comes out; a year not listed uses the latest one before it.
 */
export const BENEFIT_FIGURES: Record<number, { lowCostCents: number; minPaymentCents: number; capCents: number }> = {
	2025: { lowCostCents: 1360, minPaymentCents: 6800, capCents: 13600 },
	2026: { lowCostCents: 1390, minPaymentCents: 6950, capCents: 13900 }
};

/** IRC 6115: the disclosure is required for a quid pro quo payment over $75. */
export const QPQ_THRESHOLD_CENTS = 7500;

export function figuresFor(year: number) {
	const years = Object.keys(BENEFIT_FIGURES).map(Number).sort((a, b) => a - b);
	const y = [...years].reverse().find((x) => x <= year) ?? years[0];
	return { year: y, ...BENEFIT_FIGURES[y] };
}

export interface BenefitStatus {
	/** The benefit is insubstantial and can be ignored (no disclosure, full amount deductible). */
	insubstantial: boolean;
	/** A 6115 disclosure is required (payment over $75 and a benefit that is not insubstantial). */
	disclosure: boolean;
	/** What the statement shows as deductible. */
	deductibleCents: number;
	reason: string;
}

export function benefitStatus(amountCents: number, valueCents: number | null | undefined, token: boolean, giftDate: string): BenefitStatus | null {
	if (valueCents === null || valueCents === undefined || valueCents <= 0) return null;
	const f = figuresFor(Number(giftDate.slice(0, 4)));
	const twoPercent = Math.floor(amountCents * 0.02);
	if (valueCents <= Math.min(twoPercent, f.capCents)) {
		return { insubstantial: true, disclosure: false, deductibleCents: amountCents, reason: `The benefit is worth no more than 2% of the payment or $${(f.capCents / 100).toFixed(2)}, whichever is less, so it can be ignored.` };
	}
	if (token && amountCents >= f.minPaymentCents && valueCents <= f.lowCostCents) {
		return { insubstantial: true, disclosure: false, deductibleCents: amountCents, reason: `A low-cost item with the church's name or logo (up to $${(f.lowCostCents / 100).toFixed(2)}) for a payment of at least $${(f.minPaymentCents / 100).toFixed(2)} can be ignored.` };
	}
	const deductible = Math.max(0, amountCents - valueCents);
	if (amountCents > QPQ_THRESHOLD_CENTS) {
		return { insubstantial: false, disclosure: true, deductibleCents: deductible, reason: 'A payment over $75 that was partly for goods or services: the giver gets a written disclosure (IRC 6115).' };
	}
	return { insubstantial: false, disclosure: false, deductibleCents: deductible, reason: 'The payment is $75 or less, so no separate disclosure is required, but only the amount over the value is deductible.' };
}
