/** Deposit arithmetic, shared by the page, the slip and the tests. Amounts are integer cents. */
export interface DepositItem {
	cashCents: number;
	checks: { checkNumber: string | null; amountCents: number }[];
}

export function depositTotals(items: DepositItem[]) {
	const cashCents = items.reduce((n, i) => n + i.cashCents, 0);
	const checks = items.flatMap((i) => i.checks);
	const checkCents = checks.reduce((n, c) => n + c.amountCents, 0);
	return { cashCents, checkCents, checkCount: checks.length, totalCents: cashCents + checkCents };
}
