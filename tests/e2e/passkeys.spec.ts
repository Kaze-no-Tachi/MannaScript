/** Passkeys: add one in My account, then sign in with it and no password; it counts as two-factor. */
import { test, expect, type Page, type BrowserContext } from '@playwright/test';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

async function virtualAuthenticator(context: BrowserContext, page: Page) {
	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true }
	});
}

test('a passkey signs in without a password and satisfies two-factor for a giving role', async ({ browser }) => {
	test.setTimeout(180_000);
	const admin = await browser.newContext();
	const adminPage = await admin.newPage();
	await signIn(adminPage, 'admin@example.org');

	const ctx = await browser.newContext();
	const page = await ctx.newPage();
	await virtualAuthenticator(ctx, page);
	await signIn(page, 'treasurer@example.org');
	await page.goto('/settings/account');
	await page.waitForLoadState('networkidle');
	const ways = page.locator('[data-signin-ways]');
	await ways.getByLabel('Name for a new passkey').fill('Work laptop');
	await ways.getByRole('button', { name: 'Add a passkey' }).click();
	await expect(ways.getByText('Passkey added.')).toBeVisible();
	await expect(ways.getByLabel('Passkey name')).toHaveValue('Work laptop');
	for (const theme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: theme });
		await ways.screenshot({ path: `docs/screenshots/deployment/sign-in-ways-${theme}.png` });
	}
	await page.emulateMedia({ colorScheme: 'light' });

	// The church now requires two-factor for everyone who can see giving. The treasurer has no authenticator app.
	expect((await adminPage.request.patch('/api/v1/settings/security', { data: { twoFactorPolicy: 'giving_roles' } })).status()).toBe(200);
	try {
		await page.context().clearCookies();
		await page.goto('/sign-in');
		await page.waitForLoadState('networkidle');
		await page.screenshot({ path: 'docs/screenshots/deployment/sign-in-light.png' });
		await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
		await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
		await page.waitForLoadState('networkidle');
		// Straight in: no authenticator setup demanded, because the passkey verified the user.
		expect(new URL(page.url()).pathname).toBe('/');
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

		// With the password instead, the same account must set up an authenticator first.
		const other = await browser.newContext();
		const p2 = await other.newPage();
		await p2.goto('/sign-in');
		await p2.getByLabel('Email').fill('treasurer@example.org');
		await p2.getByLabel('Password').fill('demo-password-1');
		await p2.getByRole('button', { name: 'Sign in', exact: true }).click();
		await p2.waitForURL(/\/setup-2fa/);
		await other.close();

		// The administrator sees the passkey and removes it from the treasurer's page (a lost laptop).
		await adminPage.goto('/settings/users');
		await adminPage.waitForLoadState('networkidle');
		const row = adminPage.getByRole('row').filter({ hasText: 'treasurer@example.org' });
		await expect(row).toContainText('Passkey');
		await row.getByRole('link', { name: /^Manage/ }).click();
		await adminPage.waitForURL(/\/settings\/users\/[^/]+$/);
		await adminPage.waitForLoadState('networkidle');
		await expect(adminPage.locator('#security strong', { hasText: 'Work laptop' })).toBeVisible();
		adminPage.on('dialog', (d) => d.accept());
		await expect(async () => {
			await adminPage.getByRole('button', { name: 'Remove Work laptop' }).click();
			await expect(adminPage.getByText('Passkey removed.')).toBeVisible({ timeout: 2000 });
		}).toPass({ timeout: 30_000 });
	} finally {
		await adminPage.request.patch('/api/v1/settings/security', { data: { twoFactorPolicy: 'per_account' } });
		await admin.close();
		await ctx.close();
	}
});
