/** Groups: ministries, committees and teams for the clerk (classes are under Sunday school). Screenshots in light and dark. */
import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test('the teacher finds their class under Sunday school, not Groups', async ({ page }) => {
	await signIn(page, 'teacher@example.org');
	const nav = page.getByRole('navigation', { name: 'Main' });
	await expect(nav.getByRole('link', { name: 'My class' })).toBeVisible();
	await expect(nav.getByRole('link', { name: 'Groups' })).toHaveCount(0);
	await nav.getByRole('link', { name: 'My class' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Junior boys and girls (sample)' })).toBeVisible();
});

test('the clerk sees every group, light and dark', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await signIn(page, 'clerk@example.org');
	await page.goto('/groups');
	await expect(page.getByRole('link', { name: 'Adult choir (sample)' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Missions committee (sample)' })).toBeVisible();
	for (const theme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: theme });
		await page.goto('/groups');
		await page.screenshot({ path: `docs/screenshots/groups/groups-list-${theme}.png`, fullPage: true });
		await page.getByRole('link', { name: 'Adult choir (sample)' }).click();
		await page.waitForLoadState('networkidle');
		await page.screenshot({ path: `docs/screenshots/groups/group-page-${theme}.png`, fullPage: true });
	}
});
