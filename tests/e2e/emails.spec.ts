/**
 * Email (emails.md): an administrator edits the invite's subject in Settings, Email, sends a test, and sees
 * both in Sent mail along with the invite for a new user. Every email is rendered, light and dark, to
 * docs/emails/ for review.
 */
import { test, expect, type Page } from '@playwright/test';
import { mkdir, readdir, readFile } from 'node:fs/promises';

const MAIL_DIR = '/tmp/ms-e2e-mail';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
}

async function mailTo(to: string, since: number) {
	for (let i = 0; i < 100; i++) {
		for (const f of await readdir(MAIL_DIR).catch(() => [] as string[])) {
			if (Number(f.split('-')[0]) < since) continue;
			const m = JSON.parse(await readFile(`${MAIL_DIR}/${f}`, 'utf8'));
			if (m.to === to) return m as { subject: string; text: string; html: string };
		}
		await new Promise((r) => setTimeout(r, 100));
	}
	throw new Error('no email to ' + to);
}

test('Settings, Email: edit the invite subject, send a test, and see them in Sent mail', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'admin@example.org');
	expect((await page.request.patch('/api/v1/settings/email', { data: { host: 'smtp.e2e-email.test', from: 'office@example.org' } })).ok()).toBe(true);
	try {
		await page.goto('/settings/email');
		await page.waitForLoadState('networkidle');
		await expect(page.getByRole('heading', { level: 1, name: 'Email' })).toBeVisible();
		await page.screenshot({ path: 'docs/screenshots/emails/settings-email.png', fullPage: true });

		// Edit the invite's subject.
		await page.getByTestId('email-invite').getByRole('button', { name: 'Edit Invite' }).click();
		const dlg = page.getByRole('dialog', { name: 'Edit "Invite"' });
		await expect(dlg).toBeVisible();
		await dlg.getByLabel('Subject line').fill('Welcome to {church}, {name}');
		await page.screenshot({ path: 'docs/screenshots/emails/edit-invite.png' });
		await dlg.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByText('Saved "Invite".')).toBeVisible();
		await expect(page.getByTestId('email-invite')).toContainText('Subject: Welcome to {church}, {name}');

		// A required email has no switch; an optional one does.
		await expect(page.getByTestId('email-invite').getByRole('switch')).toHaveCount(0);
		await expect(page.getByTestId('email-follow_ups_due').getByRole('switch')).toBeVisible();

		// Send a test to me.
		await page.getByRole('button', { name: 'Send a test email to me' }).click();
		await expect(page.getByText('Test email sent to admin@example.org.')).toBeVisible();

		// A new user without a password gets the invite, with the new subject.
		const email = `ivy.invitee.${Date.now()}@example.org`;
		const since = Date.now();
		const r = await page.request.post('/api/v1/users', { data: { name: 'Ivy Invitee', email, roleKeys: ['clerk'] } });
		expect(r.status()).toBe(201);
		const m = await mailTo(email, since);
		expect(m.subject).toMatch(/^Welcome to .+, Ivy Invitee$/);

		await page.getByRole('link', { name: 'Sent mail' }).click();
		await page.waitForLoadState('networkidle');
		const table = page.getByTestId('sent-mail');
		const inviteRow = table.getByRole('row').filter({ hasText: email });
		await expect(inviteRow).toContainText('Invite');
		await expect(inviteRow).toContainText('Ivy Invitee');
		await expect(inviteRow).toContainText(/Sent|Waiting/);
		await expect(table.getByRole('row').filter({ hasText: 'MannaScript test email' }).first()).toContainText('Sent');
		await page.screenshot({ path: 'docs/screenshots/emails/sent-mail.png', fullPage: true });
	} finally {
		await page.request.patch('/api/v1/settings/email/templates/invite', { data: { subject: '' } });
		await page.request.patch('/api/v1/settings/email', { data: { host: '', from: '' } });
	}
});

test('every email, light and dark, for review in docs/emails', async ({ page }) => {
	await signIn(page, 'admin@example.org');
	const cat = await (await page.request.get('/api/v1/settings/email/templates')).json();
	const keys: string[] = [...cat.emails.map((e: { key: string }) => e.key), 'test'];
	await mkdir('docs/emails', { recursive: true });
	await page.setViewportSize({ width: 680, height: 900 });
	for (const key of keys) {
		for (const scheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme: scheme });
			const res = await page.goto(`/api/v1/settings/email/templates/${key}/preview`);
			expect(res?.status(), key).toBe(200);
			await page.screenshot({ path: `docs/emails/${key}-${scheme}.png`, fullPage: true });
		}
	}
	await page.emulateMedia({ colorScheme: 'light' });
});
