/**
 * Documents (documents.md): the clerk adds a PDF to a household and sees it listed; a first-time visitor
 * letter printed from a visitor's page is kept as a PDF under the person's Documents; letters sent to
 * three households keep one PDF on each household. Screenshots go to docs/screenshots/documents/.
 */
import { test, expect, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
}

const stamp = () => Date.now().toString(36).slice(-5);
const pdf = (note: string) => Buffer.from(`%PDF-1.4\n% ${note}\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`, 'latin1');

async function household(page: Page, name: string, zip = '47000') {
	const r = await page.request.post('/api/v1/households', { data: { name: `${name} household`, address1: '12 Sample Lane', city: 'Anytown', state: 'IN', postalCode: zip } });
	expect(r.status()).toBe(201);
	return (await r.json()) as { id: string };
}

test('add a PDF to a household and see it listed', async ({ page }) => {
	await page.setViewportSize({ width: 1400, height: 1000 });
	await signIn(page, 'clerk@example.org');
	const surname = `Docsample${stamp()}`;
	const h = await household(page, surname);
	await page.request.post('/api/v1/people', { data: { firstName: 'Hannah', lastName: surname, householdId: h.id, householdRole: 'head' } });

	await page.goto(`/households/${h.id}`);
	await page.waitForLoadState('networkidle');
	const section = page.locator('[data-panel="documents"]');
	await expect(section.getByText('No documents yet.')).toBeVisible();
	await section.getByRole('button', { name: 'Add a document' }).click();
	const dlg = page.getByRole('dialog', { name: 'Add a document' });
	await expect(dlg).toBeVisible();
	await expect(dlg.getByText("Don't upload ID cards, Social Security numbers or bank details.")).toBeVisible();
	await dlg.getByTestId('document-file').setInputFiles([
		{ name: 'Wedding_certificate.pdf', mimeType: 'application/pdf', buffer: pdf('wedding') },
		{ name: 'Membership form.pdf', mimeType: 'application/pdf', buffer: pdf('form') }
	]);
	await expect(dlg.getByTestId('picked-file')).toHaveCount(2);
	await expect(dlg.getByLabel(/^Title/).first()).toHaveValue('Wedding certificate');
	await dlg.getByLabel('Category').selectOption('Certificate');
	await mkdir('docs/screenshots/documents', { recursive: true });
	await page.screenshot({ path: 'docs/screenshots/documents/add-a-document.png' });
	await dlg.getByRole('button', { name: 'Add 2 documents' }).click();
	await expect(dlg).toBeHidden();

	const rows = section.getByTestId('document-row');
	await expect(rows).toHaveCount(2);
	await expect(section).toContainText('Wedding certificate');
	await expect(section).toContainText('Membership form');
	await expect(section).toContainText('Certificate');
	await section.scrollIntoViewIfNeeded();
	await section.screenshot({ path: 'docs/screenshots/documents/documents-section.png' });

	// Each opens through MannaScript.
	const href = await section.getByRole('link', { name: 'Wedding certificate', exact: true }).getAttribute('href');
	const r = await page.request.get(href!);
	expect(r.status()).toBe(200);
	expect(r.headers()['content-type']).toBe('application/pdf');
	expect(r.headers()['x-content-type-options']).toBe('nosniff');
});

test("print a first-time visitor letter and find its PDF under the person's Documents", async ({ page }) => {
	await page.setViewportSize({ width: 1400, height: 1000 });
	await signIn(page, 'pastor@example.org');
	const surname = `Docletter${stamp()}`;
	const h = await household(page, surname);
	const visitor = await (await page.request.post('/api/v1/people', { data: { firstName: 'Lydia', lastName: surname, householdId: h.id, householdRole: 'head', nonMemberStatus: 'visitor', firstVisitDate: '2026-12-13' } })).json();

	await page.goto(`/members/${visitor.id}`);
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: 'Write a letter' }).click();
	const dlg = page.getByRole('dialog', { name: `Write a letter to Lydia ${surname}` });
	await dlg.getByRole('button', { name: /First-time visitor/ }).click();
	const write = page.getByRole('dialog', { name: 'First-time visitor' });
	await expect(write.getByRole('img', { name: 'Page 1 of the letter' })).toBeVisible();
	const popup = page.waitForEvent('popup');
	await write.getByRole('button', { name: 'Print' }).click();
	await popup;
	await expect(page.getByRole('dialog', { name: 'Letter ready' })).toBeVisible();
	await page.getByRole('button', { name: 'Done' }).click();

	await page.reload();
	await page.waitForLoadState('networkidle');
	const docs = page.locator('[data-panel="documents"]');
	const row = docs.getByTestId('document-row');
	await expect(row).toHaveCount(1);
	await expect(row).toContainText(/First-time visitor letter, [A-Z][a-z]{2} \d{1,2}, \d{4}/);
	await expect(row).toContainText('Letter');
	const href = await row.getByRole('link', { name: /^First-time visitor letter/ }).getAttribute('href');
	const r = await page.request.get(href!);
	expect(r.status()).toBe(200);
	expect(r.headers()['content-type']).toBe('application/pdf');
	// The Letters line opens the same kept file.
	await expect(page.getByTestId('letter-row').first().getByRole('link', { name: 'Open the letter' })).toHaveAttribute('href', href!);
});

test('letters to three households keep one PDF on each household', async ({ page }) => {
	await page.setViewportSize({ width: 1400, height: 1000 });
	await signIn(page, 'clerk@example.org');
	const surname = `Docbatch${stamp()}`;
	const homes: string[] = [];
	for (const [i, first] of ['Asa', 'Boaz', 'Caleb'].entries()) {
		const h = await household(page, `${surname} ${i}`, `4710${i}`);
		await page.request.post('/api/v1/people', { data: { firstName: first, lastName: surname, householdId: h.id, householdRole: 'head', nonMemberStatus: 'visitor' } });
		homes.push(h.id);
	}

	await page.goto(`/visitors?q=${surname}`);
	await page.waitForLoadState('networkidle');
	const boxes = page.locator('tbody td.c-check input[type=checkbox]');
	await expect(boxes).toHaveCount(3);
	for (let i = 0; i < 3; i++) await boxes.nth(i).check();
	await page.getByRole('button', { name: 'Send a letter (3)' }).click();
	const dlg = page.getByRole('dialog', { name: 'Send a letter' });
	await dlg.getByLabel('Template').selectOption({ label: 'We missed you' });
	await dlg.getByRole('button', { name: 'Make the letters' }).click();
	const ready = page.getByRole('dialog', { name: 'Letters ready' });
	const letters = await ready.getByRole('link', { name: 'Open the letters (PDF)' }).getAttribute('href');
	expect((await page.request.get(letters!)).status()).toBe(200);
	await ready.getByRole('button', { name: 'Done' }).click();

	for (const id of homes) {
		await page.goto(`/households/${id}`);
		await page.waitForLoadState('networkidle');
		const row = page.locator('[data-panel="documents"]').getByTestId('document-row');
		await expect(row).toHaveCount(1);
		await expect(row).toContainText('We missed you letter');
	}
});
