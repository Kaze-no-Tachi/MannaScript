/**
 * End to end, in a real browser, against the demo church (SEED_DEMO=true):
 * 1. the clerk adds a member with a new household and a cropped photo;
 * 2. the clerk records "received by letter" and a baptism;
 * 3. the treasurer imports giving history and sees fund totals;
 * 4. the clerk generates the pictorial directory PDF.
 */
import { test, expect, type Page } from '@playwright/test';
import sharp from 'sharp';
import * as OTPAuth from 'otpauth';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const PASSWORD = 'demo-password-1';
const lastName = 'Playwrightson';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test.describe.configure({ mode: 'serial' });

/** Clicks a button until its dialog opens (the first click can land before the page has finished loading). */
async function openDialog(page: Page, button: string, dialog: string, exact = false) {
	const dlg = page.getByRole('dialog', { name: dialog });
	await expect(async () => {
		if (!(await dlg.isVisible())) await page.getByRole('button', { name: button, exact }).click();
		await expect(dlg).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	return dlg;
}

test('clerk adds a member received by letter, with a new household and a photo, from one form', async ({ page }) => {
	const dir = path.join(os.tmpdir(), 'ms-e2e');
	await mkdir(dir, { recursive: true });
	const photo = path.join(dir, 'portrait.jpg');
	await writeFile(photo, await sharp({ create: { width: 900, height: 600, channels: 3, background: { r: 176, g: 122, b: 31 } } }).jpeg().toBuffer());

	await signIn(page, 'clerk@example.org');
	await expect(page.getByRole('heading', { name: /Welcome/ })).toBeVisible();
	// Groups start closed; the People label goes to Members.
	await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^People/ }).click();
	await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible();
	await page.getByRole('link', { name: 'Add member' }).click();

	await page.waitForLoadState('networkidle');
	await page.getByLabel('First name').fill('Tobias');
	await page.getByLabel('Last name').fill(lastName);
	await page.getByLabel('Mobile phone').fill('(812) 555-0190');
	await page.getByLabel('Birth date').fill('1984-03-11');
	await page.getByLabel('Choose one').selectOption('received_letter');
	await page.getByLabel('Date received').fill('2026-11-08');
	await page.getByLabel('Business meeting', { exact: true }).fill('2026-11-04');
	await page.getByLabel('From which church').fill('Calvary Fictional Baptist Church, Sampleville, KY');
	await page.getByLabel('Household name').fill(`${lastName} household`);
	await page.getByLabel('Street').fill('12 Sample St');
	await page.getByLabel('City').fill('Sampletown');

	await page.getByLabel('Choose a photo').setInputFiles(photo);
	await page.getByLabel('Zoom').fill('1.5');
	await page.getByRole('button', { name: 'Save photo' }).click();
	await expect(page.getByAltText('Cropped preview')).toBeVisible();

	await page.getByRole('button', { name: 'Add person' }).click();
	await expect(page.getByRole('heading', { name: `Tobias ${lastName}` })).toBeVisible();
	await expect(page.getByText(`${lastName} household`).first()).toBeVisible();
	await expect(page.getByText('Received by letter').first()).toBeVisible();
	await expect(page.getByText('Voted at the business meeting of Nov 4, 2026')).toBeVisible();
	await expect(page.locator('.chip', { hasText: 'Member' }).first()).toBeVisible();
	const img = page.getByRole('img', { name: `Tobias ${lastName}` });
	await expect(img).toHaveAttribute('src', /\/photos\/[0-9a-f-]+/);
	const src = await img.getAttribute('src');
	const res = await page.request.get(src!);
	expect(res.headers()['content-type']).toBe('image/jpeg');
});

test('clerk records a baptism at another church on the member page', async ({ page }) => {
	await signIn(page, 'clerk@example.org');
	await page.goto('/members?q=' + lastName);
	await page.getByRole('link', { name: `Tobias ${lastName}` }).click();

	await expect(page.getByText('Received by letter').first()).toBeVisible();

	// Spiritual records' button opens the one Record an event dialog with a spiritual record picked.
	const sp = page.getByRole('dialog', { name: 'Record an event' });
	await expect(async () => {
		if (!(await sp.isVisible())) await page.getByRole('region', { name: 'Spiritual records' }).getByRole('button', { name: 'Add salvation or baptism' }).click();
		await expect(sp).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await sp.getByLabel('Baptized', { exact: true }).check();
	await sp.getByLabel('Date', { exact: true }).fill('1999-08-01');
	await sp.getByLabel('At another church').check();
	await sp.getByLabel('Which church').fill('Calvary Fictional Baptist Church, Sampleville, KY');
	await sp.getByLabel('Baptized by').fill('Bro. Sample');
	await sp.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByText('Aug 1, 1999')).toBeVisible();
	await expect(page.getByText('Baptized by Bro. Sample')).toBeVisible();
});

test('treasurer imports giving history and sees fund totals', async ({ page }) => {
	await signIn(page, 'treasurer@example.org');
	// Groups start closed: open Settings, then Import.
	const nav = page.getByRole('navigation', { name: 'Main' });
	await expect(async () => {
		const show = nav.getByRole('button', { name: /Show Settings pages/ });
		if (await show.isVisible()) await show.click();
		await expect(nav.getByRole('link', { name: 'Import', exact: true })).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await nav.getByRole('link', { name: 'Import', exact: true }).click();
	await page.getByLabel('What is in the file').selectOption('giving');
	await page.getByLabel('Where it came from').selectOption('servant-keeper-giving');
	await page.getByLabel('CSV file').setInputFiles(path.join('tests', 'e2e', 'fixtures', 'giving-by-envelope-SAMPLE.csv'));
	await expect(page.getByRole('heading', { name: '2. Match the columns' })).toBeVisible();
	await expect(page.getByLabel('Field for Envelope Number')).toHaveValue('unit.envelopeNumber');
	await page.getByRole('button', { name: 'Preview' }).click();
	await expect(page.getByRole('heading', { name: '3. Preview' })).toBeVisible();
	const contributions = page.getByRole('row', { name: /Contributions/ });
	await expect(contributions).toContainText('5');
	await page.getByRole('button', { name: /Import 5 rows/ }).click();
	await expect(page.getByRole('heading', { name: 'Import finished' })).toBeVisible();

	// The Giving page has Record an offering (counted totals) for the treasurer, beside Record a gift.
	await page.goto('/giving');
	await page.waitForLoadState('networkidle');
	const rec = await openDialog(page, 'Record an offering', 'Record an offering');
	await expect(rec.getByLabel('Counted cash')).toBeVisible();
	await rec.getByRole('button', { name: 'Close' }).click();

	// Giving by fund is a standard report now (reports.md), for any date range.
	await page.goto('/reports/giving-by-fund?range=custom&from=2026-01-01&to=2026-12-31');
	const row = page.getByRole('row', { name: /Christmas offering \(sample\)/ });
	await expect(row).toContainText('$175.00');
	await page.goto('/giving?q=214');
	await page.getByRole('link', { name: /Sampleton/ }).first().click();
	await expect(page.locator('.env', { hasText: '#214' })).toBeVisible();
	await expect(page.getByText(/History through .* was imported from Servant Keeper/)).toBeVisible();
});

test('clerk generates the pictorial directory PDF', async ({ page }) => {
	await signIn(page, 'clerk@example.org');
	// Groups start closed: open People, then Directory.
	const nav = page.getByRole('navigation', { name: 'Main' });
	await expect(async () => {
		const show = nav.getByRole('button', { name: /Show People pages/ });
		if (await show.isVisible()) await show.click();
		await expect(nav.getByRole('link', { name: 'Directory' })).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await nav.getByRole('link', { name: 'Directory' }).click();
	await expect(page.getByRole('heading', { name: 'Directory' })).toBeVisible();
	await expect(page.getByText(`Tobias ${lastName}`)).toBeVisible();
	const link = page.getByRole('link', { name: 'Pictorial directory (PDF)' });
	const href = await link.getAttribute('href');
	const res = await page.request.get(href!);
	expect(res.status()).toBe(200);
	expect(res.headers()['content-type']).toBe('application/pdf');
	const body = await res.body();
	expect(body.subarray(0, 5).toString()).toBe('%PDF-');
	expect(body.length).toBeGreaterThan(20_000);
});

test('a deacon turns on two-factor sign-in from Settings', async ({ page }) => {
	await signIn(page, 'deacon@example.org');
	await page.goto('/settings/account');
	await page.getByRole('link', { name: 'Turn on two-factor sign-in' }).click();
	await page.getByLabel('Confirm your password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Start' }).click();
	const secret = (await page.locator('code').first().textContent())!.trim();
	const code = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), digits: 6, period: 30 }).generate();
	await page.getByLabel(/6-digit code/).fill(code);
	await page.getByRole('button', { name: 'Turn on two-factor sign-in' }).click();
	await expect(page.getByText('Two-factor sign-in is on.', { exact: false }).first()).toBeVisible();
	// Turn it off again: later specs (custom reports) sign in as the demo deacon with a password only.
	// The page has just loaded after the redirect: wait until it is interactive before clicking.
	await page.waitForLoadState('networkidle');
	await expect(async () => {
		await page.getByRole('button', { name: 'Turn off', exact: true }).click();
		await expect(page.getByLabel('Confirm your password')).toBeVisible({ timeout: 1000 });
	}).toPass();
	await page.getByLabel('Confirm your password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Turn off two-factor sign-in' }).click();
	await expect(page.getByRole('link', { name: 'Turn on two-factor sign-in' })).toBeVisible();
});

test('a counter enters a batch from the keyboard, balances it and closes it', async ({ page }) => {
	await signIn(page, 'counter@example.org');
	// Groups start closed; the Giving label sends a counter to their offerings.
	await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Giving/ }).click();
	await expect(page.getByRole('heading', { name: 'Offerings' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	const dlg = await openDialog(page, 'Record an offering', 'Record an offering');
	await dlg.getByLabel('Service').fill('Sunday morning (e2e)');
	await dlg.getByLabel('Counted cash').fill('70.00');
	await dlg.getByLabel('Total of checks').fill('240.00');
	await dlg.getByRole('button', { name: 'Start entering gifts' }).click();
	await expect(page.getByRole('heading', { name: 'Sunday morning (e2e)' })).toBeVisible();
	await page.waitForLoadState('networkidle');

	const envelope = page.getByLabel('Envelope', { exact: true });
	await expect(envelope).toBeFocused();
	const k = page.keyboard;
	/** Presses Tab until the field is focused (keyboard only; the number of funds can vary). */
	const tabTo = async (label: string) => {
		const target = page.getByLabel(label, { exact: true });
		for (let i = 0; i < 12 && !(await target.evaluate((el) => el === document.activeElement)); i++) await k.press('Tab');
		await expect(target).toBeFocused();
	};
	// Gift 1: envelope 214, tithes 240 by check 5100. Tab order: envelope, each fund, check number, Add.
	await k.type('214');
	await expect(page.locator('#who')).toContainText('Sampleton');
	await tabTo('Tithes and offerings');
	await k.type('240');
	await tabTo('Check no.');
	await k.type('5100');
	await k.press('Enter');
	await expect(page.getByRole('cell', { name: 'Aaron and Lydia Sampleton' })).toBeVisible();
	await expect(envelope).toBeFocused();

	// Gift 2: envelope 231, 50.00 cash (no check number).
	await k.type('231');
	await expect(page.locator('#who')).not.toBeEmpty();
	await tabTo('Tithes and offerings');
	await k.type('50');
	await k.press('Enter');
	await expect(page.getByText('Short $20.00')).toBeVisible();
	await expect(envelope).toBeFocused();

	// Gift 3: loose cash 20.00. Ticking the box moves the cursor to the first amount.
	await tabTo('Loose cash (no envelope)');
	await k.press('Space');
	await expect(page.locator('.amounts input').first()).toBeFocused();
	await tabTo('Tithes and offerings');
	await k.type('20');
	await k.press('Enter');

	// Nothing carries over: the next gift is not loose and not cash by default.
	await expect(envelope).toBeFocused();
	await expect(envelope).toBeEnabled();
	await expect(page.getByLabel('Loose cash (no envelope)')).not.toBeChecked();
	await expect(page.getByLabel('Check no.')).toHaveValue('');
	await expect(page.getByLabel('Tithes and offerings')).toHaveValue('');
	const rows = page.locator('tbody tr');
	await expect(rows.filter({ hasText: 'Loose or unidentified' })).toContainText('Cash');
	await expect(rows.filter({ hasText: 'Sampleton' })).toContainText('Check');

	// A gift with no amount says so next to the amounts, and the page does not jump.
	await k.type('214');
	const before = await page.getByRole('button', { name: /^Add/ }).boundingBox();
	await k.press('Enter');
	await expect(page.getByText('Enter an amount.')).toBeVisible();
	expect((await page.getByRole('button', { name: /^Add/ }).boundingBox())!.y).toBe(before!.y);
	await envelope.fill('');

	await expect(page.getByText('Balanced. Close the offering to lock it.')).toBeVisible();
	await page.getByRole('button', { name: 'Close offering' }).click();
	await expect(page).toHaveURL(/\/giving\/offerings$/);
	await expect(page.getByRole('link', { name: 'Sunday morning (e2e)' })).toHaveCount(0);
});

test('the clerk never sees giving, and a phone-sized screen still works', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await signIn(page, 'clerk@example.org');
	await page.getByRole('button', { name: 'Menu' }).click();
	await expect(page.getByRole('link', { name: 'Giving' })).toHaveCount(0);
	const res = await page.request.get('/giving');
	expect(res.status()).toBe(403);
	await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^People/ }).click();
	await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible();
});
