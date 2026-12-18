/** Record an event: the clerk records "received by experience and baptism" and both sections of the page show it. */
import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test('the clerk records received by experience and baptism in one dialog', async ({ page }) => {
	await signIn(page, 'clerk@example.org');
	const made = await page.request.post('/api/v1/people', { data: { firstName: 'Eliab', lastName: 'Recordwell', nonMemberStatus: 'visitor' } });
	expect(made.status()).toBe(201);
	const id = (await made.json()).id;
	await page.goto(`/members/${id}`);
	await page.waitForLoadState('networkidle');
	const dlg = page.getByRole('dialog', { name: 'Record an event' });
	await expect(async () => {
		if (!(await dlg.isVisible())) await page.getByRole('button', { name: 'Record an event' }).first().click();
		await expect(dlg).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await dlg.getByLabel('by experience and baptism').check();
	await dlg.getByLabel('Date', { exact: true }).fill('2026-12-13');
	await dlg.getByLabel('Baptized by').fill('Bro. Example Pastor');
	await dlg.getByLabel('Saved on').fill('2026-11-29');
	await dlg.getByLabel('Led to the Lord by').fill('Demo Soul-winner');
	for (const theme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: theme });
		await page.setViewportSize({ width: 1440, height: 1100 });
		await page.screenshot({ path: `docs/screenshots/restyle/dialog-record-event-${theme}-1440.png` });
	}
	await page.emulateMedia({ colorScheme: 'light' });
	await dlg.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(dlg).toBeHidden();

	const book = page.getByRole('region', { name: 'Church book' });
	await expect(book).toContainText('Received by experience and baptism');
	await expect(book).toContainText('Baptism recorded');
	const spiritual = page.getByRole('region', { name: 'Spiritual records' });
	await expect(spiritual).toContainText('Dec 13, 2026');
	await expect(spiritual).toContainText('Baptized by Bro. Example Pastor');
	await expect(spiritual).toContainText('Nov 29, 2026');
	await expect(spiritual).toContainText('Led to the Lord by Demo Soul-winner');
});
