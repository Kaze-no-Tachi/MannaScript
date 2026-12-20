/**
 * Visitation, end to end against the demo church: a Visitation team member records a visit as Saved on a
 * phone-sized screen; the clerk sees the person under "Saved but not yet baptized", records the baptism,
 * and joins them by experience and baptism from the Visitors page. Their visits stay with them.
 */
import { test, expect, type Page } from '@playwright/test';

const PASSWORD = 'demo-password-1';
const first = 'Zebulon';
const last = 'Visitwright';
const full = `${first} ${last}`;

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

async function openDialog(page: Page, button: string, dialog: string, exact = false) {
	const dlg = page.getByRole('dialog', { name: dialog });
	await expect(async () => {
		if (!(await dlg.isVisible())) await page.getByRole('button', { name: button, exact }).click();
		await expect(dlg).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	return dlg;
}

test.describe.configure({ mode: 'serial' });

test('a visitation worker records a Saved visit on a phone; the clerk baptizes and receives them', async ({ browser }) => {
	// The clerk adds the visitor (the visitation team cannot add people).
	const clerkCtx = await browser.newContext();
	const clerk = await clerkCtx.newPage();
	await signIn(clerk, 'clerk@example.org');
	const made = await clerk.request.post('/api/v1/people', { data: { firstName: first, lastName: last, nonMemberStatus: 'visitor', firstVisitDate: '2026-12-06' } });
	expect(made.status()).toBe(201);

	// The soul-winner, on a phone.
	const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
	const phone = await phoneCtx.newPage();
	await signIn(phone, 'visitation@example.org');
	await phone.getByRole('button', { name: 'Menu' }).click();
	const nav = phone.getByRole('navigation', { name: 'Main' });
	await expect(nav.getByRole('link', { name: 'Giving' })).toHaveCount(0);
	await expect(async () => {
		const show = nav.getByRole('button', { name: /Show People pages/ });
		if (await show.isVisible()) await show.click();
		await expect(nav.getByRole('link', { name: /^Visitors/ })).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await nav.getByRole('link', { name: /^Visitors/ }).click();
	await expect(phone.getByRole('heading', { name: 'Visitors' })).toBeVisible();
	await phone.getByLabel('Search visitors').fill(last);
	const row = phone.getByRole('row').filter({ hasText: full });
	await expect(row).toHaveCount(1);
	await expect(row.getByText('Not contacted')).toBeVisible();
	await row.getByRole('link', { name: 'Record a visit' }).click();

	await expect(phone.getByRole('heading', { name: 'Record a visit' })).toBeVisible();
	await phone.waitForLoadState('networkidle');
	await expect(async () => {
		await phone.getByLabel('Gospel presented').check();
		await phone.getByLabel('Saved', { exact: true }).check();
		await expect(phone.getByLabel('Led to the Lord by')).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await phone.getByLabel('Note').fill('Prayed on the porch (sample).');
	await phone.getByLabel('What next').fill('Talk about baptism');
	await phone.getByRole('button', { name: 'Save visit' }).click();
	await phone.waitForURL((u) => u.pathname === '/visitors');
	await phone.getByLabel('Search visitors').fill(last);
	await expect(phone.getByRole('row').filter({ hasText: full }).getByText('Saved, not baptized')).toBeVisible();
	await phoneCtx.close();

	// The clerk: the dashboard card, the baptism, then Join from the Visitors page.
	await clerk.goto('/');
	await clerk.getByRole('link', { name: 'Saved but not yet baptized' }).click();
	await expect(clerk.getByRole('row').filter({ hasText: full })).toHaveCount(1);
	await clerk.getByRole('link', { name: full }).click();
	await expect(clerk.getByText('Prayed on the porch (sample).')).toBeVisible();
	// Already saved (from the visit), so the dialog opens on Baptized.
	const sp = clerk.getByRole('dialog', { name: 'Record an event' });
	await expect(async () => {
		if (!(await sp.isVisible())) await clerk.getByRole('region', { name: 'Spiritual records' }).getByRole('button', { name: 'Add salvation or baptism' }).click();
		await expect(sp).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await expect(sp.getByLabel('Baptized', { exact: true })).toBeChecked();
	await sp.getByLabel('Date', { exact: true }).fill('2026-12-13');
	await sp.getByLabel('Baptized by').fill('Bro. Example Pastor');
	await sp.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(clerk.getByText('Baptized by Bro. Example Pastor')).toBeVisible();

	await clerk.goto('/visitors?q=' + last);
	await clerk.waitForLoadState('networkidle');
	await expect(async () => {
		const item = clerk.getByRole('menuitem', { name: 'Receive as member' });
		if (!(await item.isVisible())) await clerk.getByRole('row').filter({ hasText: full }).getByRole('button', { name: `More for ${full}` }).click();
		await expect(item).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await clerk.getByRole('menuitem', { name: 'Receive as member' }).click();
	await clerk.waitForURL(/\/join$/);
	await clerk.waitForLoadState('networkidle');
	await expect(clerk.getByLabel('How are they being received?')).toHaveValue('received_experience_baptism');
	await expect(clerk.getByText(/Baptized here Dec 13, 2026/)).toBeVisible();
	await clerk.getByLabel('Date received').fill('2026-12-13');
	await clerk.getByRole('button', { name: 'Receive into membership' }).click();
	await clerk.waitForURL(/\/members\/[0-9a-f-]+$/);
	await expect(clerk.getByText('Received by experience and baptism').first()).toBeVisible();
	await expect(clerk.getByRole('region', { name: 'Visits' }).getByText('Saved', { exact: true })).toBeVisible();

	await clerk.goto('/members?q=' + last);
	await expect(clerk.getByRole('link', { name: full })).toBeVisible();
	await clerk.goto('/visitors?q=' + last);
	await expect(clerk.getByRole('row').filter({ hasText: full })).toHaveCount(0);
	await clerkCtx.close();
});
