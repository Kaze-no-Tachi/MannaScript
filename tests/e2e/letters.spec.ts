/**
 * Letters (letters.md): the pastor edits the first-time visitor template (an unknown field is caught
 * before saving), prints one letter from a visitor's page (it shows under Letters after), and the clerk
 * sends "You're invited" to people picked on the Members list, with labels. Each starting template is
 * rendered to docs/letters/ for review.
 */
import { test, expect, type Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
}

type Tpl = { id: string; kind: string | null; name: string; body: string; closing: string; signatureName: string; signatureTitle: string; allowEmail: boolean };

test('Settings, Letters: edit the first-time visitor template, catching an unknown field', async ({ page }) => {
	await page.setViewportSize({ width: 1400, height: 1000 });
	await signIn(page, 'pastor@example.org');
	const before = ((await (await page.request.get('/api/v1/letters/templates')).json()) as Tpl[]).find((t) => t.kind === 'first_visit')!;
	try {
		await page.goto('/settings/letters');
		await page.waitForLoadState('networkidle');
		await expect(page.getByRole('heading', { level: 1, name: 'Letters' })).toBeVisible();
		await page.getByRole('button', { name: /^First-time visitor/ }).click();
		const body = page.getByLabel('Letter', { exact: true });
		await expect(body).toHaveValue(before.body);

		await body.fill(before.body + '\n\nAsk for {Pastor}.');
		await expect(page.getByTestId('field-error')).toContainText('{Pastor} is not a merge field');
		await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();

		await body.fill(before.body + '\n\nWe have a nursery for the little ones every service.');
		await expect(page.getByTestId('field-error')).toHaveCount(0);
		await expect(page.getByRole('img', { name: 'Page 1 of the sample letter' })).toBeVisible();
		await mkdir('docs/screenshots/letters', { recursive: true });
		await page.screenshot({ path: 'docs/screenshots/letters/settings-letters.png', fullPage: true });
		await page.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(page.getByText('Saved "First-time visitor".')).toBeVisible();
		const after = ((await (await page.request.get('/api/v1/letters/templates')).json()) as (Tpl & { version: number })[]).find((t) => t.kind === 'first_visit')!;
		expect(after.body).toContain('nursery for the little ones');
		expect(after.version).toBeGreaterThan(1);
	} finally {
		await page.request.patch(`/api/v1/letters/templates/${before.id}`, { data: { name: before.name, body: before.body, closing: before.closing, signatureName: before.signatureName, signatureTitle: before.signatureTitle, allowEmail: before.allowEmail } });
	}
});

test("Write a letter: print one letter from a visitor's page", async ({ page }) => {
	await page.setViewportSize({ width: 1400, height: 1000 });
	await signIn(page, 'pastor@example.org');
	const surname = `Letterby${Date.now().toString(36).slice(-5)}`;
	const h = await (await page.request.post('/api/v1/households', { data: { name: `${surname} household`, address1: '12 Sample Lane', city: 'Anytown', state: 'IN', postalCode: '47000' } })).json();
	const visitor = await (await page.request.post('/api/v1/people', { data: { firstName: 'Vera', lastName: surname, householdId: h.id, householdRole: 'head', nonMemberStatus: 'visitor', firstVisitDate: '2026-12-13' } })).json();

	await page.goto(`/members/${visitor.id}`);
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: 'Write a letter' }).click();
	const dlg = page.getByRole('dialog', { name: `Write a letter to Vera ${surname}` });
	await expect(dlg).toBeVisible();
	await expect(dlg.getByRole('button', { name: /First-time visitor/ })).toContainText('First visit: Dec 13');
	await expect(dlg.getByRole('button', { name: /Plain letter/ })).toBeVisible();
	await dlg.getByRole('button', { name: /First-time visitor/ }).click();

	const write = page.getByRole('dialog', { name: 'First-time visitor' });
	await expect(write.getByLabel('Letter', { exact: true })).toHaveValue(/December 13, 2026/);
	await write.getByLabel(/Personal note/).fill('We were so glad to meet you on Sunday.');
	await expect(write.getByRole('img', { name: 'Page 1 of the letter' })).toBeVisible();
	await mkdir('docs/screenshots/letters', { recursive: true });
	await page.screenshot({ path: 'docs/screenshots/letters/write-a-letter.png' });

	const popup = page.waitForEvent('popup');
	await write.getByRole('button', { name: 'Print' }).click();
	await popup;
	await expect(page.getByRole('dialog', { name: 'Letter ready' })).toBeVisible();
	const href = await page.getByRole('link', { name: 'Open the letter again (PDF)' }).getAttribute('href');
	const pdf = await page.request.get(href!);
	expect(pdf.headers()['content-type']).toBe('application/pdf');
	await page.getByRole('button', { name: 'Done' }).click();

	await page.reload();
	await page.waitForLoadState('networkidle');
	const row = page.getByTestId('letter-row').first();
	await expect(row).toContainText('First-time visitor');
	await expect(row).toContainText('Printed');
	await expect(row.getByRole('link', { name: 'Open the letter' })).toBeVisible();

	// It counts as a contact: the visitor is no longer "not contacted".
	const rows = await (await page.request.get(`/api/v1/visitors?filter=not_contacted&q=${surname}`)).json();
	expect(rows).toEqual([]);
});

test("Send a letter: You're invited to people picked on the Members list, with labels", async ({ page }) => {
	await page.setViewportSize({ width: 1400, height: 1000 });
	await signIn(page, 'clerk@example.org');
	await page.goto('/members');
	await page.waitForLoadState('networkidle');
	const boxes = page.locator('tbody td.c-check input[type=checkbox]');
	for (let i = 0; i < 3; i++) await boxes.nth(i).check();
	await page.getByRole('button', { name: 'Send a letter (3)' }).click();
	const dlg = page.getByRole('dialog', { name: 'Send a letter' });
	await expect(dlg).toBeVisible();
	await dlg.getByLabel('Template').selectOption({ label: "You're invited" });
	await dlg.getByLabel('Name').fill('Fall revival meetings');
	await dlg.getByLabel('Date').fill('Sunday, March 7');
	await dlg.getByLabel('Time').fill('6:00 pm');
	await dlg.getByLabel('Place').fill('In the church auditorium');
	await dlg.getByLabel(/Also make mailing labels/).check();
	await page.screenshot({ path: 'docs/screenshots/letters/send-a-letter.png' });
	await dlg.getByRole('button', { name: 'Make the letters' }).click();

	const ready = page.getByRole('dialog', { name: 'Letters ready' });
	await expect(ready.getByTestId('letters-ready')).toContainText('from "You\'re invited"');
	const letters = await ready.getByRole('link', { name: 'Open the letters (PDF)' }).getAttribute('href');
	const labels = await ready.getByRole('link', { name: 'Labels (PDF)' }).getAttribute('href');
	for (const url of [letters!, labels!]) {
		const r = await page.request.get(url);
		expect(r.status(), url).toBe(200);
		expect(r.headers()['content-type']).toBe('application/pdf');
	}
	await ready.getByRole('button', { name: 'Done' }).click();
	await expect(ready).toBeHidden();
});

test('each starting template rendered for docs/letters', async ({ page }) => {
	await signIn(page, 'admin@example.org');
	const all = (await (await page.request.get('/api/v1/letters/templates')).json()) as Tpl[];
	await mkdir('docs/letters', { recursive: true });
	const file: Record<string, string> = { first_visit: 'first-time-visitor', missed_you: 'we-missed-you', invited: 'youre-invited', plain: 'plain-letter' };
	for (const t of all.filter((x) => x.kind)) {
		const r = await page.request.post('/api/v1/letters/preview', { data: { sample: true, ppi: 110, template: { name: t.name, body: t.body, closing: t.closing, signatureName: t.signatureName, signatureTitle: t.signatureTitle, allowEmail: t.allowEmail } } });
		expect(r.ok(), t.name).toBe(true);
		const out = (await r.json()) as { pages: number; images: string[] };
		expect(out.pages, t.name).toBe(1);
		await writeFile(`docs/letters/${file[t.kind!]}.png`, Buffer.from(out.images[0].split(',')[1], 'base64'));
	}
});
