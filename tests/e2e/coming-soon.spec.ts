/**
 * Planned features in the menu (coming-soon.md): the Soon pill and what a screen reader hears, the
 * Coming soon page, and the church setting that hides them.
 */
import { test, expect, type Page } from '@playwright/test';

const PASSWORD = 'demo-password-1';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test.describe.configure({ mode: 'serial' });

test('a Soon link is marked, reads as "coming soon", and opens its page', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'pastor@example.org');
	const nav = page.getByRole('navigation', { name: 'Main' });
	// Messages is all Soon: its heading carries the pill too. Services and events has real pages now.
	await expect(nav.getByRole('link', { name: 'Messages, coming soon' })).toBeVisible();
	await expect(nav.getByRole('link', { name: 'Services and events', exact: true })).toBeVisible();
	await expect(async () => {
		const show = nav.getByRole('button', { name: /Show Services and events pages/ });
		if (await show.isVisible()) await show.click();
		await expect(nav.getByRole('link', { name: 'Events, coming soon' })).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	const link = nav.getByRole('link', { name: 'Events, coming soon' });
	// The pill is an outline, not the filled count badge.
	const pill = link.getByText('Soon', { exact: true });
	await expect(pill).toBeVisible();
	expect(await pill.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
	await page.locator('aside').screenshot({ path: 'docs/screenshots/navigation/sidebar-soon.png' });
	await link.click();
	await expect(page.getByRole('heading', { name: 'Events', level: 1 })).toBeVisible();
	await expect(page.getByTestId('soon-page')).toContainText('Coming soon');
	await expect(page.getByTestId('soon-page')).toContainText('A church calendar of services');
	await expect(page.getByRole('link', { name: 'Back to the dashboard' })).toBeVisible();
	await page.screenshot({ path: 'docs/screenshots/navigation/soon-events.png', fullPage: true });
});

test('with the church setting off, Soon links are gone and /soon/events is a 404', async ({ page, browser }) => {
	await signIn(page, 'admin@example.org');
	await page.goto('/settings/church');
	await page.waitForLoadState('networkidle');
	const box = page.getByLabel('Show coming soon features in the menu');
	await expect(box).toBeChecked();
	await box.uncheck();
	await expect(page.getByText('Saved.').first()).toBeVisible();
	try {
		const ctx = await browser.newContext();
		const pastor = await ctx.newPage();
		await signIn(pastor, 'pastor@example.org');
		const nav = pastor.getByRole('navigation', { name: 'Main' });
		await expect(nav.locator('a[href^="/soon/"]')).toHaveCount(0);
		await expect(nav.getByRole('link', { name: /^Messages/ })).toHaveCount(0);
		await expect(nav.getByRole('link', { name: 'Reports', exact: true })).toHaveCount(1);
		const res = await pastor.goto('/soon/events');
		expect(res?.status()).toBe(404);
		await expect(pastor.getByRole('heading', { name: "That page doesn't exist." })).toBeVisible();
		await ctx.close();
	} finally {
		await page.reload();
		await page.waitForLoadState('networkidle');
		await page.getByLabel('Show coming soon features in the menu').check();
		await expect(page.getByText('Saved.').first()).toBeVisible();
	}
});
