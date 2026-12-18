import { describe, it, expect } from 'vitest';
import { depositTotals } from '../../src/lib/deposits';

describe('deposit totals', () => {
	it('cash plus checks equals the sum of the items', () => {
		const items = [
			{ cashCents: 12550, checks: [{ checkNumber: '101', amountCents: 5000 }, { checkNumber: '102', amountCents: 2500 }] },
			{ cashCents: 0, checks: [{ checkNumber: '9', amountCents: 10000 }] },
			{ cashCents: 2000, checks: [] }
		];
		const t = depositTotals(items);
		expect(t).toEqual({ cashCents: 14550, checkCents: 17500, checkCount: 3, totalCents: 32050 });
		const itemSum = items.reduce((n, i) => n + i.cashCents + i.checks.reduce((m, c) => m + c.amountCents, 0), 0);
		expect(t.cashCents + t.checkCents).toBe(itemSum);
	});

	it('is zero for an empty deposit', () => {
		expect(depositTotals([])).toEqual({ cashCents: 0, checkCents: 0, checkCount: 0, totalCents: 0 });
	});
});
