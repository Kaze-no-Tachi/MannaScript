/** Optional: screenshots of the main screens for comparing with docs/mockups. Run with SCREENSHOTS=1. */
import { test } from '@playwright/test';

test.skip(!process.env.SCREENSHOTS, 'set SCREENSHOTS=1 to capture screens');

async function signIn(page: import('@playwright/test').Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
}

test('capture screens', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await signIn(page, 'clerk@example.org');
	await page.goto('/members');
	await page.screenshot({ path: 'test-results/screens/members.png' });
	await page.getByRole('link', { name: /Sampleton/ }).first().click();
	await page.waitForLoadState('networkidle');
	await page.screenshot({ path: 'test-results/screens/member-profile.png' });
});

test('capture the giving unit screen', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await signIn(page, 'treasurer@example.org');
	await page.goto('/giving?q=214');
	await page.getByRole('link', { name: /Sampleton/ }).first().click();
	await page.waitForLoadState('networkidle');
	await page.screenshot({ path: 'test-results/screens/giving-unit.png' });
});
