/**
 * Standard reports (reports.md part 1): the pastor opens Reports by section, opens a few reports, changes
 * the date range, sorts by a header, downloads the CSV and opens the PDF; the clerk sees no Giving
 * section. Screenshots in docs/screenshots/reports/.
 */
import { test, expect, type Page } from '@playwright/test';

const PASSWORD = 'demo-password-1';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test('the pastor opens reports, changes the range, sorts, and saves CSV and PDF', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'pastor@example.org');
	await page.goto('/reports');
	for (const name of ['Church book', 'Outreach', 'Attendance', 'Giving', 'People']) await expect(page.getByRole('heading', { name, exact: true }).first()).toBeVisible();
	await page.screenshot({ path: 'docs/screenshots/reports/reports-page.png', fullPage: true });

	// Giving by fund: last year, then sorted by its total.
	// In the Giving section (the demo's saved "Giving by fund this year" is under My reports).
	await page.getByTestId('reports-giving').getByRole('link', { name: 'Giving by fund' }).click();
	await expect(page.getByRole('heading', { name: 'Giving by fund', level: 1 })).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Dates').selectOption('last_year');
	await expect(page).toHaveURL(/range=last_year/);
	const lastYear = String(new Date().getFullYear() - 1);
	await expect(page.getByTestId('report-range')).toContainText(lastYear);
	const table = page.getByTestId('report-table');
	await expect(table).toBeVisible();
	await table.getByRole('button', { name: 'Total', exact: true }).click();
	await expect(table.locator('th[aria-sort="ascending"]')).toHaveCount(1);
	await expect(page).toHaveURL(/sort=total/);
	await page.screenshot({ path: 'docs/screenshots/reports/giving-by-fund.png', fullPage: true });

	// The CSV downloads, for the same range.
	const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'CSV' }).click()]);
	expect(download.suggestedFilename()).toMatch(new RegExp(`^giving-by-fund-${lastYear}-01-01-to-${lastYear}-12-31\\.csv$`));

	// The PDF opens.
	const pdfHref = await page.getByRole('link', { name: 'PDF' }).getAttribute('href');
	const pdf = await page.request.get(pdfHref!);
	expect(pdf.status()).toBe(200);
	expect(pdf.headers()['content-type']).toContain('application/pdf');
	expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');

	// A custom range on the visitor funnel, and a count opens its list.
	await page.goto('/reports/visitor-funnel');
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Dates').selectOption('custom');
	await expect(page).toHaveURL(/range=custom/);
	await page.getByLabel('From').fill(`${new Date().getFullYear() - 1}-07-01`);
	await page.getByLabel('From').dispatchEvent('change');
	await expect(page).toHaveURL(new RegExp(`from=${new Date().getFullYear() - 1}-07-01`));
	await page.screenshot({ path: 'docs/screenshots/reports/visitor-funnel.png', fullPage: true });
	const first = page.getByTestId('report-table').getByRole('link', { name: 'First visit' });
	await first.click();
	await expect(page.getByRole('heading', { name: 'Visitor funnel: First visit' })).toBeVisible();

	// Givers to check on says what it is for.
	await page.goto('/reports/givers-to-check-on');
	await expect(page.getByTestId('report-note')).toHaveText('For pastoral care, not collections.');

	// A report with a chart.
	await page.goto('/reports/received-dismissed?range=last_12_months');
	await expect(page.locator('figure.chart svg')).toBeVisible();
	await page.screenshot({ path: 'docs/screenshots/reports/received-dismissed.png', fullPage: true });

	await page.goto('/reports/missing-information');
	await expect(page.getByTestId('report-table')).toBeVisible();
	await page.screenshot({ path: 'docs/screenshots/reports/missing-information.png' });
});

test('the clerk sees no giving reports', async ({ page }) => {
	await signIn(page, 'clerk@example.org');
	await page.goto('/reports');
	await expect(page.getByRole('heading', { name: 'Church book', exact: true }).first()).toBeVisible();
	await expect(page.locator('#giving')).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Givers to check on' })).toHaveCount(0);
	const r = await page.request.get('/api/v1/reports/standard/giving-by-fund');
	expect(r.status()).toBe(403);
});
