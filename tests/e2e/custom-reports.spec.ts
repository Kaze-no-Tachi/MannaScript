/**
 * Custom reports (reports.md part 2): the clerk builds a People report (members with no birth date,
 * grouped by household), reorders a column, saves it and shares it with the deacons; the deacon opens it
 * under Church reports and exports the PDF and mailing labels. Screenshots in docs/screenshots/reports/.
 */
import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test('build a People report, save it, share it with the deacons, and export it as a deacon', async ({ page, browser }) => {
	const name = `Members with no birth date ${Date.now().toString(36)}`;
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'clerk@example.org');
	await page.goto('/reports/new');
	await page.waitForLoadState('networkidle');
	await expect(page.getByRole('heading', { level: 1, name: 'New report' })).toBeVisible();
	// Only subjects the clerk may see: no Gifts (the clerk has no giving permission).
	await expect(page.getByRole('radio', { name: /People/ })).toBeChecked();
	await expect(page.getByRole('radio', { name: /Gifts/ })).toHaveCount(0);

	await page.getByLabel('Status', { exact: true }).selectOption('members');
	await page.getByLabel('No birth date', { exact: true }).check();
	await page.getByLabel('Add a column', { exact: true }).selectOption('birthDate');
	const cols = page.getByTestId('rb-column');
	await expect(cols.last()).toContainText('Birth date');
	await page.getByRole('button', { name: 'Move Birth date up' }).click();
	// name, status, household, mobile phone, email, birth date: up one puts it before Email.
	await expect(cols.nth(4)).toContainText('Birth date');
	await page.getByRole('button', { name: 'Remove Email' }).click();
	await page.getByLabel('Group by', { exact: true }).selectOption('household');
	await page.getByLabel('Report name', { exact: true }).fill(name);
	await page.getByLabel('Deacon (read-only)', { exact: true }).check();
	await expect(page.getByTestId('rb-preview-count')).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.screenshot({ path: 'docs/screenshots/reports/builder.png', fullPage: true });

	await page.getByRole('button', { name: 'Save report' }).click();
	await page.waitForURL(/\/reports\/custom\/[0-9a-f-]{36}$/);
	await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
	const url = page.url();
	await page.waitForLoadState('networkidle');
	await page.screenshot({ path: 'docs/screenshots/reports/saved-report.png', fullPage: true });

	// The deacon finds it under Church reports and opens it.
	const ctx = await browser.newContext({ baseURL: new URL(url).origin, viewport: { width: 1280, height: 900 } });
	const deacon = await ctx.newPage();
	await signIn(deacon, 'deacon@example.org');
	await deacon.goto('/reports/custom');
	await deacon.waitForLoadState('networkidle');
	const shared = deacon.getByTestId('shared-report').filter({ hasText: name });
	await expect(shared).toContainText('from');
	await deacon.screenshot({ path: 'docs/screenshots/reports/church-reports.png', fullPage: true });
	await shared.getByRole('link', { name }).click();
	await deacon.waitForURL(url);
	await expect(deacon.getByRole('heading', { level: 1, name })).toBeVisible();
	// Shared, not owned: Save a copy instead of Change.
	await expect(deacon.getByRole('link', { name: 'Save a copy' })).toBeVisible();
	await expect(deacon.getByRole('link', { name: 'Change' })).toHaveCount(0);

	const pdfHref = await deacon.getByRole('link', { name: 'PDF' }).getAttribute('href');
	const pdf = await deacon.request.get(pdfHref!);
	expect(pdf.status()).toBe(200);
	expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
	const labelsHref = await deacon.getByRole('link', { name: 'one per household' }).getAttribute('href');
	const labels = await deacon.request.get(labelsHref!);
	expect(labels.status()).toBe(200);
	expect(labels.headers()['content-type']).toBe('application/pdf');
	expect((await labels.body()).subarray(0, 5).toString()).toBe('%PDF-');
	const csv = await deacon.request.get((await deacon.getByRole('link', { name: 'CSV' }).getAttribute('href'))!);
	expect((await csv.text()).split('\r\n')[0]).toBe('"Name","Status","Household","Mobile phone","Birth date"');
	await ctx.close();
});
