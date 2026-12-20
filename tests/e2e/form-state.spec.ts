/**
 * Forms follow the page's data: going from one member's edit page to another's without a full reload
 * shows the second person's values, not the first's (polish pass, item 19).
 */
import { test, expect, type Page } from '@playwright/test';

const PASSWORD = 'demo-password-1';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test('one member edit page to another, without a reload, shows the second person', async ({ page }) => {
	await signIn(page, 'clerk@example.org');
	const h = await (await page.request.post('/api/v1/households', { data: { name: 'Formstate household' } })).json();
	const mk = async (firstName: string, role: string, mobilePhone: string) =>
		(await (await page.request.post('/api/v1/people', { data: { firstName, lastName: 'Formstate', householdId: h.id, householdRole: role, mobilePhone } })).json()).id as string;
	const a = await mk('Abigail', 'head', '812-555-0101');
	await mk('Barnabas', 'spouse', '812-555-0102');

	await page.goto(`/members/${a}/edit`);
	await page.waitForLoadState('networkidle');
	await expect(page.getByLabel('First name')).toHaveValue('Abigail');
	// A marker on the window survives client-side navigation and is gone after a full reload.
	await page.evaluate(() => ((window as unknown as { __stay: number }).__stay = 1));

	await page.getByRole('link', { name: 'Back to Abigail Formstate' }).click();
	await page.waitForURL(`**/members/${a}`);
	await page.getByRole('link', { name: 'Barnabas Formstate' }).first().click();
	await page.waitForURL((u) => /\/members\/[0-9a-f-]{36}$/.test(u.pathname) && !u.pathname.endsWith(a));
	await page.getByRole('link', { name: 'Edit', exact: true }).click();
	await page.waitForURL(/\/edit$/);

	expect(await page.evaluate(() => (window as unknown as { __stay?: number }).__stay)).toBe(1);
	await expect(page.getByLabel('First name')).toHaveValue('Barnabas');
	await expect(page.getByLabel('Mobile phone')).toHaveValue('812-555-0102');
});
