/**
 * UI restyle checks in a real browser: the theme switch saves and survives a reload; "Match this device"
 * follows prefers-color-scheme; the first HTML already carries a saved choice (no flash); sections fold
 * from the keyboard while header actions stay reachable; focus is visible in both themes; large type
 * does not overflow at 1280px.
 */
import { test, expect, type Page } from '@playwright/test';

const USER = 'superintendent@example.org';

async function signIn(page: Page) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(USER);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test.describe.configure({ mode: 'serial' });

test('the sidebar switch saves the theme, and it survives a reload with no flash', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'light' });
	await signIn(page);
	const html = page.locator('html');
	await expect(html).toHaveAttribute('data-theme', 'light');
	const sw = page.getByRole('button', { name: 'Dark mode' });
	await expect(sw).toHaveAttribute('aria-pressed', 'false');
	await sw.click();
	await expect(html).toHaveAttribute('data-theme', 'dark');
	await expect(sw).toHaveAttribute('aria-pressed', 'true');
	await expect(sw).toContainText('Light mode');
	// Saved: the server's first response already says dark, even though the device says light.
	await expect.poll(async () => (await (await page.request.get('/members', { headers: { accept: 'text/html' } })).text()).match(/<html[^>]*>/)![0]).toContain('data-theme="dark"');
	await page.reload();
	await expect(html).toHaveAttribute('data-theme', 'dark');
	await expect(page.getByRole('button', { name: 'Dark mode' })).toHaveAttribute('aria-pressed', 'true');
});

test('Match this device follows prefers-color-scheme', async ({ page }) => {
	await signIn(page);
	await page.goto('/settings/account');
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Match this device').check();
	await expect(page.locator('html')).toHaveAttribute('data-theme-pref', 'system');
	await page.emulateMedia({ colorScheme: 'dark' });
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
	await page.emulateMedia({ colorScheme: 'light' });
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
	await page.emulateMedia({ colorScheme: 'dark' });
	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('sections fold from the keyboard; header actions are reachable without folding; focus is visible', async ({ page }) => {
	await signIn(page);
	const people = await (await page.request.get('/api/v1/people?q=Sampleton')).json();
	await page.goto(`/members/${people[0].id}`);
	await page.waitForLoadState('networkidle');
	const church = page.locator('section.sec-wrap', { has: page.getByRole('heading', { name: 'Church book' }) });
	const details = church.locator('details.sec');
	const summary = church.locator('summary');
	for (const theme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: theme });
		await summary.focus();
		await page.keyboard.press('Enter');
		await expect(details).not.toHaveAttribute('open', '');
		await page.keyboard.press('Space');
		await expect(details).toHaveAttribute('open', '');
		const outline = await summary.evaluate((el) => getComputedStyle(el).outlineStyle + ' ' + getComputedStyle(el).outlineWidth);
		expect(outline, theme).toMatch(/solid 3px/);
	}
	// Contact has an Edit action only for editors; the Visits section's action is next after its summary.
	const contact = page.locator('section.sec-wrap', { has: page.getByRole('heading', { name: 'Contact' }) });
	await contact.locator('summary').focus();
	await page.keyboard.press('Tab');
	const focused = await page.evaluate(() => document.activeElement?.closest('details')?.querySelector('summary h2')?.textContent ?? '');
	expect(focused).not.toBe('');
	await expect(contact.locator('details.sec')).toHaveAttribute('open', '');
});

test('large type does not overflow at 1280px', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page);
	await page.request.patch('/api/v1/me/preferences', { data: { largeType: true } });
	const people = await (await page.request.get('/api/v1/people?q=Sampleton')).json();
	for (const path of ['/', '/members', `/members/${people[0].id}`, '/households', '/roll', '/settings/account']) {
		await page.goto(path);
		await page.waitForLoadState('networkidle');
		await expect(page.locator('html')).toHaveClass(/large-type/);
		const w = await page.evaluate(() => document.documentElement.scrollWidth);
		expect(w, path).toBeLessThanOrEqual(1280);
	}
	await page.request.patch('/api/v1/me/preferences', { data: { largeType: false } });
	await page.request.patch('/api/v1/me/preferences', { data: { theme: 'system' } });
});
