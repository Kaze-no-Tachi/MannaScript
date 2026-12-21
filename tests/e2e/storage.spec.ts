/** Settings, Storage: what MannaScript uses, its growth and the R2 estimate; Backups lists the documents archive. */
import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test('an administrator reads the Storage page and counts again', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'admin@example.org');
	await page.goto('/settings');
	await page.getByRole('link', { name: /Storage/ }).first().click();
	await expect(page).toHaveURL(/\/settings\/storage$/);
	await expect(page.getByRole('heading', { level: 1, name: 'Storage' })).toBeVisible();
	const now = page.getByRole('table', { name: 'Storage now' });
	await expect(now.getByRole('rowheader', { name: 'Database' })).toBeVisible();
	await expect(now.getByRole('rowheader', { name: 'Photos' })).toBeVisible();
	await expect(page.getByRole('meter').first()).toBeVisible();
	await expect(page.getByRole('table', { name: 'Growth by month' }).getByRole('row')).toHaveCount(7);
	await expect(page.getByTestId('projection')).toHaveText(/^At this rate: /);
	await expect(page.getByTestId('r2-month')).toHaveText(/^(Free|\$\d+\.\d\d)$/);
	await expect(page.getByText(/R2 is free up to 10 GB-month/)).toBeVisible();

	await page.getByRole('button', { name: 'Count again now' }).click();
	await expect(page.getByText(/the last nightly count was/)).toBeVisible();
	await page.screenshot({ path: 'docs/screenshots/storage/storage-page.png', fullPage: true });

	// Backups shows the documents archive with each backup.
	await page.goto('/settings/backups');
	await page.waitForLoadState('networkidle');
	await expect(page.getByRole('columnheader', { name: /Documents/ })).toBeVisible();
	await expect(page.getByText('Each backup has the whole database, every photo and every document.')).toBeVisible();
});

test('the Storage page is not in the clerk\'s menu', async ({ page }) => {
	await signIn(page, 'clerk@example.org');
	await page.goto('/settings');
	await expect(page.getByRole('link', { name: /^Storage/ })).toHaveCount(0);
	const r = await page.goto('/settings/storage');
	expect(r?.status()).toBe(403);
});
