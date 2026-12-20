/** Groups: the teacher takes attendance for their class; the clerk sees every group. Screenshots in light and dark. */
import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test('the teacher takes attendance for their class', async ({ page }) => {
	await signIn(page, 'teacher@example.org');
	// Groups start closed: open People, then Groups.
	const nav = page.getByRole('navigation', { name: 'Main' });
	await expect(async () => {
		const show = nav.getByRole('button', { name: /Show People pages/ });
		if (await show.isVisible()) await show.click();
		await expect(nav.getByRole('link', { name: 'Groups' })).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await nav.getByRole('link', { name: 'Groups' }).click();
	await expect(page.getByRole('row')).toHaveCount(2); // header and their one class
	await page.getByRole('link', { name: 'Junior boys and girls (sample)' }).click();
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Meeting date').fill('2026-12-13');
	await page.getByRole('button', { name: 'Take attendance' }).click();
	const boxes = page.getByRole('group', { name: /Present on/ }).getByRole('checkbox');
	await expect(boxes.first()).toBeVisible();
	await boxes.first().check();
	await page.getByRole('button', { name: 'Save attendance' }).click();
	await expect(page.getByRole('status')).toContainText('Attendance for Dec 13, 2026 saved: 1 of');
	await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);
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
