/** The grouped menu: folding by keyboard, remembered folds, old addresses, and sidebar screenshots per role. */
import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test('only the current group is open; opened and closed groups are remembered; old addresses redirect', async ({ page }) => {
	await signIn(page, 'clerk@example.org');
	const nav = page.getByRole('navigation', { name: 'Main' });
	// On the dashboard no group holds the current page, so every group starts closed.
	await expect(nav.getByRole('link', { name: 'Spiritual records' })).toBeHidden();
	const show = nav.getByRole('button', { name: /Show Church book pages/ });
	await show.focus();
	await page.keyboard.press('Enter');
	await expect(nav.getByRole('link', { name: 'Spiritual records' })).toBeVisible();
	await page.reload();
	await page.waitForLoadState('networkidle');
	await expect(nav.getByRole('link', { name: 'Spiritual records' })).toBeVisible();
	await nav.getByRole('button', { name: /Hide Church book pages/ }).click();
	await expect(nav.getByRole('link', { name: 'Spiritual records' })).toBeHidden();
	await page.reload();
	await page.waitForLoadState('networkidle');
	await expect(nav.getByRole('link', { name: 'Spiritual records' })).toBeHidden();
	// The group holding the current page is always open.
	await page.goto('/roll');
	await page.waitForLoadState('networkidle');
	await expect(nav.getByRole('link', { name: 'Spiritual records' })).toBeVisible();
	await expect(nav.getByRole('link', { name: 'Church roll' })).toHaveAttribute('aria-current', 'page');
	// The People label goes to Members (short paths people type redirect too).
	await nav.getByRole('link', { name: /^People/ }).click();
	await expect(page.getByRole('heading', { name: 'Members', level: 1 })).toBeVisible();
	await page.goto('/admin/church');
	await expect(page).toHaveURL(/\/settings\/import$|\/settings\/church$|\/settings$/);
	await page.goto('/import');
	await expect(page).toHaveURL(/\/settings\/import$/);
});

for (const [email, who] of [['admin@example.org', 'admin'], ['treasurer@example.org', 'treasurer'], ['clerk@example.org', 'clerk'], ['teacher@example.org', 'teacher']] as const) {
	test(`sidebar for ${who}, light and dark`, async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 1000 });
		await signIn(page, email);
		for (const theme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme: theme });
			await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
			await page.locator('aside').screenshot({ path: `docs/screenshots/navigation/sidebar-${who}-${theme}.png` });
		}
	});
}
