/**
 * G1 to G3 against the demo church: the Treasurer records a one-off check from a member's Giving panel,
 * sees it in this year's total and in Gifts outside offerings, then issues a statement for the household
 * and finds the gift on it. The Clerk opens the same member and sees no Giving panel.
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

const money = (s: string) => Math.round(Number(s.replace(/[$,]/g, '')) * 100);

test('the treasurer records a one-off check from a member page and issues a statement; the clerk sees no giving', async ({ browser }) => {
	const ctx = await browser.newContext();
	const page = await ctx.newPage();
	await signIn(page, 'treasurer@example.org');
	const people = await (await page.request.get('/api/v1/people?q=Sampleton')).json();
	const member = people.find((p: { firstName: string }) => p.firstName === 'Aaron') ?? people[0];
	await page.goto(`/members/${member.id}`);
	await page.waitForLoadState('networkidle');

	const panel = page.getByRole('region', { name: 'Giving' });
	await expect(panel).toBeVisible();
	const year = new Date().getFullYear();
	const totalText = panel.locator('.big');
	const before = money((await totalText.textContent()) ?? '0');

	// Record a one-off check: the giver is filled in and locked.
	const dlg = page.getByRole('dialog', { name: 'Record a gift' });
	await expect(async () => {
		if (!(await dlg.isVisible())) await panel.getByRole('button', { name: 'Record a gift' }).click();
		await expect(dlg).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await expect(dlg.getByText('#214')).toBeVisible();
	await expect(dlg.getByText('Aaron and Lydia Sampleton')).toBeVisible();
	await dlg.getByLabel('Tithes and offerings', { exact: true }).fill('125');
	await dlg.getByLabel('Check number').fill('9901');
	await dlg.getByLabel('Note', { exact: true }).fill('Came by mail (e2e)');
	await dlg.getByRole('button', { name: /^Save gift/ }).click();
	await expect(dlg.getByRole('status')).toContainText('Saved: $125.00 check');
	await dlg.getByRole('button', { name: 'Done' }).click();
	await expect(async () => expect(money((await totalText.textContent()) ?? '0')).toBe(before + 12500)).toPass({ timeout: 10_000 });
	await expect(panel.getByRole('cell', { name: /Check 9901 · Direct/ })).toBeVisible();

	// It is in Gifts outside offerings, with nothing to close.
	await page.goto('/giving/offerings');
	await page.getByRole('main').getByRole('link', { name: 'Gifts outside offerings' }).click();
	await expect(page.getByRole('heading', { name: 'Gifts outside offerings' })).toBeVisible();
	await expect(page.getByRole('row', { name: /Came by mail \(e2e\)/ })).toContainText('9901');

	// A statement for the household for this year, with the gift on it.
	await page.goto(`/members/${member.id}`);
	await page.waitForLoadState('networkidle');
	const sd = page.getByRole('dialog', { name: /^Statement for/ });
	await expect(async () => {
		if (!(await sd.isVisible())) await panel.getByRole('button', { name: 'Statement' }).click();
		await expect(sd).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await expect(sd.getByLabel('Year', { exact: true })).toHaveValue(String(new Date().getMonth() + 1 <= 4 ? year - 1 : year));
	await sd.getByLabel('Year', { exact: true }).selectOption(String(year));
	await expect(sd.getByTestId('statement-check')).toContainText('Contribution statement');
	await sd.getByRole('button', { name: 'Issue' }).click();
	await expect(sd.getByRole('status').first()).toContainText('Issued');
	const href = await sd.getByRole('link', { name: 'Download or print' }).getAttribute('href');
	const id = href!.split('/')[4];
	const st = await (await page.request.get(`/api/v1/statements/${id}`)).json();
	expect(st.data.gifts.some((g: { checkNumber: string | null; amountCents: number }) => g.checkNumber === '9901' && g.amountCents === 12500)).toBe(true);
	expect((await page.request.get(href!)).status()).toBe(200);
	await ctx.close();

	// The clerk sees the same member with no Giving panel.
	const clerkCtx = await browser.newContext();
	const clerk = await clerkCtx.newPage();
	await signIn(clerk, 'clerk@example.org');
	await clerk.goto(`/members/${member.id}`);
	await expect(clerk.getByRole('heading', { name: 'Church book' })).toBeVisible();
	await expect(clerk.getByRole('region', { name: 'Giving' })).toHaveCount(0);
	await expect(clerk.getByText('Record a gift')).toHaveCount(0);
	await clerkCtx.close();
});
