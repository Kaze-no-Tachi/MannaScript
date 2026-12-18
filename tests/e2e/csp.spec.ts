/** The content security policy holds on every page in use: no blocked script, style, image or font. */
import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
}

test('no page breaks the content security policy', async ({ page }) => {
	test.setTimeout(240_000);
	const violations: string[] = [];
	page.on('console', (m) => {
		if (/Content Security Policy|Refused to (load|execute|apply)/i.test(m.text())) violations.push(`${page.url()}: ${m.text()}`);
	});
	await signIn(page, 'admin@example.org');
	const links = await page.locator('nav a[href^="/"]').evaluateAll((as) => [...new Set(as.map((a) => (a as HTMLAnchorElement).getAttribute('href')!))]);
	const extra = ['/members', '/households', '/settings/church', '/settings/account', '/giving/deposits'];
	for (const href of [...links, ...extra]) {
		await page.goto(href);
		await page.waitForLoadState('networkidle');
	}
	await page.goto('/members');
	const person = await page.locator('table a[href^="/members/"]').first().getAttribute('href');
	if (person) {
		await page.goto(person);
		await page.waitForLoadState('networkidle');
	}
	expect(violations).toEqual([]);
});
