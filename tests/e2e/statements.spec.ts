/**
 * Phase 2, P2 to P4 against the demo church: the treasurer enters a banquet ticket and prints the IRC 6115
 * receipt at once, sees the faith promise bar and report, and runs the year-end statements.
 */
import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

async function openDialog(page: Page, button: string, dialog: string) {
	const dlg = page.getByRole('dialog', { name: dialog });
	await expect(async () => {
		if (!(await dlg.isVisible())) await page.getByRole('button', { name: button }).first().click();
		await expect(dlg).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	return dlg;
}

test('the treasurer records a banquet ticket, prints the receipt, and runs the year-end statements', async ({ page }) => {
	await signIn(page, 'treasurer@example.org');

	// A banquet ticket in an offering: the receipt is offered as soon as the gift is entered.
	await page.goto('/giving/offerings');
	await page.waitForLoadState('networkidle');
	const dlg = await openDialog(page, 'Record an offering', 'Record an offering');
	await dlg.getByLabel('Service').fill('Missions banquet (e2e)');
	await dlg.getByLabel('Counted cash').fill('0');
	await dlg.getByLabel('Total of checks').fill('100.00');
	await dlg.getByRole('button', { name: 'Start entering gifts' }).click();
	await expect(page.getByRole('heading', { name: 'Missions banquet (e2e)' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Envelope', { exact: true }).fill('214');
	await expect(page.locator('#who')).toContainText('Sampleton');
	await page.getByLabel('Missions (faith promise)', { exact: true }).fill('100');
	await page.getByLabel('Check no.').fill('7001');
	await page.getByRole('button', { name: /Giver received something/ }).click();
	await page.getByLabel('Goods or services').fill('Two banquet dinners (e2e)');
	await page.getByLabel('Estimated value').fill('40');
	await page.getByRole('button', { name: /^Add/ }).click();
	const notice = page.getByRole('status').filter({ hasText: 'needs a written disclosure' });
	await expect(notice).toBeVisible();
	const href = await notice.getByRole('link', { name: 'Print the receipt' }).getAttribute('href');
	const receipt = await page.request.get(href!);
	expect(receipt.status()).toBe(200);
	expect(receipt.headers()['content-type']).toBe('application/pdf');
	await expect(page.getByRole('row', { name: /Two banquet dinners \(e2e\)/ })).toBeVisible();
	await page.getByRole('button', { name: 'Close offering' }).click();
	await expect(page).toHaveURL(/\/giving\/offerings$/);

	// The faith promise bar on the giving unit, and the report.
	await page.goto('/giving?q=214');
	await page.getByRole('link', { name: /Sampleton/ }).first().click();
	await expect(page.getByText(/% of \$1,200\.00 promised/)).toBeVisible();
	await expect(page.getByRole('cell', { name: /Two banquet dinners \(e2e\)/ })).toContainText('deductible $60.00');
	await page.getByRole('navigation', { name: 'Giving' }).getByRole('link', { name: 'Faith promise' }).click();
	await expect(page.getByRole('heading', { name: 'Faith promise' })).toBeVisible();
	await expect(page.getByRole('row', { name: /Sampleton/ })).toContainText('$1,200.00');

	// Year-end statements for 2026.
	await page.getByRole('navigation', { name: 'Giving' }).getByRole('link', { name: 'Statements' }).click();
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Year', { exact: true }).selectOption('2026');
	await expect(page.getByText('Mail 2026 statements by')).toBeVisible();
	await expect(page.getByText('Jan 31, 2027')).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: 'Run full year statements' }).click();
	await expect(page).toHaveURL(/\/giving\/statements\/[0-9a-f-]+$/);
	await expect(page.getByRole('heading', { name: 'Statements, Jan 1, 2026 to Dec 31, 2026' })).toBeVisible();
	const row = page.getByRole('row', { name: /Aaron and Lydia Sampleton/ });
	await expect(row).toContainText('bought something');
	const pdf = await page.request.get((await row.getByRole('link', { name: /Statement for/ }).getAttribute('href'))!);
	expect(pdf.status()).toBe(200);
	const all = await page.request.get((await page.getByRole('link', { name: 'Print all (one PDF)' }).getAttribute('href'))!);
	expect(all.status()).toBe(200);
});
