/** Deposits: the treasurer puts what is waiting into a deposit, prints the slip and marks it deposited. */
import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test('the treasurer builds a deposit, prints the slip and marks it deposited', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await signIn(page, 'treasurer@example.org');
	// Something to deposit: a one-off check.
	const units = await (await page.request.get('/api/v1/giving-units?q=214')).json();
	const funds = await (await page.request.get('/api/v1/funds')).json();
	await page.request.post('/api/v1/gifts', { data: { givingUnitId: units[0].id, giftDate: '2026-12-14', checkNumber: '6001', gifts: [{ fundId: funds[0].id, amountCents: 7500 }] } });
	await page.goto('/giving/deposits');
	await expect(page.getByRole('region', { name: 'Not yet deposited' })).toContainText('check 6001');
	await page.waitForLoadState('networkidle');
	const start = page.getByRole('dialog', { name: 'Start a deposit' });
	await expect(async () => {
		if (!(await start.isVisible())) await page.getByRole('button', { name: 'Start a deposit' }).click();
		await expect(start).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await start.getByRole('button', { name: 'Start', exact: true }).click();
	await page.waitForURL(/\/giving\/deposits\/[0-9a-f-]+$/);
	await page.waitForLoadState('networkidle');
	await page.getByRole('region', { name: 'Counted, not yet deposited' }).getByRole('button', { name: 'Add all' }).click();
	await expect(page.getByRole('region', { name: 'In this deposit' })).toContainText('check 6001');
	const slip = await page.request.get((await page.getByRole('link', { name: 'Print deposit slip' }).getAttribute('href'))!);
	expect(slip.status()).toBe(200);
	for (const theme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: theme });
		await page.screenshot({ path: `docs/screenshots/deposits/deposit-${theme}.png`, fullPage: true });
	}
	await page.emulateMedia({ colorScheme: 'light' });
	const dlg = page.getByRole('dialog', { name: 'Mark deposited' });
	await expect(async () => {
		if (!(await dlg.isVisible())) await page.getByRole('button', { name: 'Mark deposited' }).click();
		await expect(dlg).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await dlg.getByLabel('Bank reference').fill('E2E-1');
	await dlg.getByRole('button', { name: 'Mark deposited' }).click();
	await expect(page.locator('.head-card')).toContainText('Deposited, ref. E2E-1');
	await expect(page.getByRole('region', { name: 'Counted, not yet deposited' })).toHaveCount(0);
});
