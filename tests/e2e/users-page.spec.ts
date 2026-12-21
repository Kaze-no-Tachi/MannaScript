/**
 * Settings › Users (users-page.md): the list fits at 1280px, Manage opens the user's page, an administrator
 * signs out one of their sessions, and sends a new password link to someone who never signed in.
 * Screenshots in docs/screenshots/users/.
 */
import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page, email: string, password = 'demo-password-1') {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

const stamp = Date.now().toString().slice(-6);

test('the list fits at 1280px and Manage opens the user page', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'admin@example.org');
	await page.goto('/settings/users');
	await page.waitForLoadState('networkidle');
	const table = page.getByTestId('users');
	await expect(table).toBeVisible();
	await expect(page.getByTestId('user-counts')).toContainText('active');
	// No sideways scrolling: neither the page nor the table's own scroll box.
	const fits = await page.evaluate(() => {
		const wrap = document.querySelector('[data-testid="users"]')!.closest('.table-wrap') as HTMLElement;
		return { page: document.documentElement.scrollWidth <= window.innerWidth, table: wrap.scrollWidth <= wrap.clientWidth + 1 };
	});
	expect(fits).toEqual({ page: true, table: true });
	await expect(table.getByRole('columnheader', { name: /Last active/ })).toBeVisible();
	await page.screenshot({ path: 'docs/screenshots/users/list.png', fullPage: true });

	const row = table.getByRole('row').filter({ hasText: 'clerk@example.org' });
	await row.getByRole('link', { name: /^Manage/ }).click();
	await page.waitForURL(/\/settings\/users\/[^/]+$/);
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	for (const s of ['Account', 'Roles and access', 'Sign-in and security', 'Sessions', 'Connected apps', 'Recent activity', 'Danger zone']) {
		await expect(page.locator('summary').filter({ hasText: s }).first()).toBeVisible();
	}
	await expect(page.getByTestId('access-summary')).toContainText('Can see giving: no.');
	await page.screenshot({ path: 'docs/screenshots/users/detail.png', fullPage: true });
});

test('an administrator signs out one session of a user', async ({ page, browser }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'admin@example.org');
	const email = `sessions-${stamp}@example.org`;
	const made = await page.request.post('/api/v1/users', { data: { name: 'Pat Sessionsample', email, password: 'sessions-password-1', roleKeys: ['deacon'] } });
	expect(made.status()).toBe(201);
	const id = (await made.json()).user.id as string;

	const other = await browser.newContext();
	const theirs = await other.newPage();
	await signIn(theirs, email, 'sessions-password-1');

	await page.goto(`/settings/users/${id}`);
	await page.waitForLoadState('networkidle');
	const sessions = page.getByTestId('sessions');
	await expect(sessions.getByRole('row')).toHaveCount(2);
	await expect(page.getByTestId('last-sign-in')).toContainText('Password');
	await sessions.getByRole('button', { name: /^Sign out/ }).click();
	await expect(page.getByText('That session was signed out.')).toBeVisible();
	await expect(page.getByText('Not signed in anywhere.')).toBeVisible();

	// Their next click finds them signed out.
	await theirs.goto('/');
	await theirs.waitForURL(/\/sign-in/);
	await other.close();
});

test('sends a new link to someone who never signed in', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'admin@example.org');
	const made = await page.request.post('/api/v1/users', { data: { name: 'Lee Invitesample', email: `invite-${stamp}@example.org`, roleKeys: ['deacon'] } });
	expect(made.status()).toBe(201);
	const id = (await made.json()).user.id as string;

	await page.goto('/settings/users');
	await page.waitForLoadState('networkidle');
	await expect(page.getByTestId('users').getByRole('row').filter({ hasText: `invite-${stamp}@example.org` })).toContainText('Invite not used');

	await page.goto(`/settings/users/${id}`);
	await page.waitForLoadState('networkidle');
	await expect(page.getByTestId('invite-status')).toContainText('Waiting to be used');
	await page.getByRole('button', { name: 'Send a new link' }).click();
	await expect(page.getByText('A new link was made.')).toBeVisible();
	await expect(page.locator('code').filter({ hasText: '/reset-password/' })).toBeVisible();
	await page.screenshot({ path: 'docs/screenshots/users/invite.png', fullPage: true });
});
