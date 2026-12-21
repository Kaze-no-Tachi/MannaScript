/** Branding: the administrator sets the church's look for printed pieces. */
import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test('the Branding section: colors with a live sample, a logo preview, and the sign-in page', async ({ page, browser }) => {
	await page.setViewportSize({ width: 1440, height: 1100 });
	await signIn(page, 'admin@example.org');
	await page.goto('/settings/church');
	await page.waitForLoadState('networkidle');
	const sec = page.locator('[data-branding]');
	await sec.getByLabel('Short name').fill('Example Baptist');
	await sec.getByLabel('Tagline').fill('Preaching Christ crucified');
	await sec.getByLabel('Service times').fill('Sunday School 10:00 a.m.\nMorning worship 11:00 a.m.\nWednesday prayer 7:00 p.m.');
	await sec.getByRole('checkbox', { name: 'Primary color' }).check();
	await sec.getByLabel('Primary color hex').fill('#E8C547');
	await expect(sec.getByText(/light for text on white paper/)).toBeVisible();
	await sec.getByLabel('Primary color hex').fill('#7A1F1F');
	await expect(sec.getByText(/light for text on white paper/)).toHaveCount(0);
	// A white logo for the menu bar: it would vanish on paper, so the church name stands in and a hint says so.
	await sec.getByLabel('Logo for dark backgrounds').setInputFiles(path.resolve('fixtures/branding/light.svg'));
	await expect(sec.getByText('Logo saved.')).toBeVisible();
	await expect(sec.getByTestId('light-logo-hint')).toHaveText("This logo is light and won't show on white paper. Upload a dark version.");
	await expect(sec.getByTestId('logo-light')).toContainText('Example Baptist');
	await expect(sec.getByTestId('logo-dark').locator('img')).toBeVisible();
	await sec.getByLabel('Logo for white paper').setInputFiles(path.resolve('fixtures/branding/plain.svg'));
	await expect(sec.getByTestId('light-logo-hint')).toHaveCount(0);
	await expect(sec.getByTestId('logo-light').locator('img')).toBeVisible();
	// Typed but not saved yet: a logo upload keeps it.
	await expect(sec.getByLabel('Short name')).toHaveValue('Example Baptist');
	await expect(sec.getByLabel('Tagline')).toHaveValue('Preaching Christ crucified');
	await sec.getByRole('button', { name: 'Save branding' }).click();
	await expect(sec.getByText('Saved.')).toBeVisible();
	await page.waitForLoadState('networkidle');
	for (const theme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: theme });
		await sec.screenshot({ path: `docs/screenshots/branding/branding-section-${theme}.png` });
	}
	await page.emulateMedia({ colorScheme: 'light' });
	await expect(page.locator('.church-id')).toContainText('Example Baptist');
	const sample = await page.request.get('/api/v1/settings/branding/sample');
	expect(sample.headers()['content-type']).toContain('application/pdf');

	const ctx = await browser.newContext();
	const anon = await ctx.newPage();
	await anon.goto('/sign-in');
	await expect(anon.locator('.church img')).toBeVisible();
	await anon.screenshot({ path: 'docs/screenshots/branding/sign-in-light.png' });
	await ctx.close();
	// Put things back for the other browser tests.
	await page.request.delete('/api/v1/settings/branding/logo');
	await page.request.delete('/api/v1/settings/branding/logo?for=paper');
	await page.request.patch('/api/v1/settings/church', { data: { shortName: '', tagline: '', primaryColor: '', serviceTimes: [] } });
});
