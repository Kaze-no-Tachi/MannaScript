/**
 * Service attendance: an usher on a 400px phone enters a head count; the pastor reads the report.
 * Screenshots in docs/screenshots/attendance/.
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

test('an usher on a phone enters a count', async ({ page }) => {
	await page.setViewportSize({ width: 400, height: 860 });
	await signIn(page, 'usher@example.org');
	// The Usher starts on the count form.
	await expect(page).toHaveURL(/\/attendance$/);
	await expect(page.getByRole('heading', { name: 'Record a count', level: 1 })).toBeVisible();
	await expect(page.getByLabel('Date')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
	// One service is preselected (the one nearest now).
	await expect(page.getByRole('radio', { checked: true })).toHaveCount(1);
	await page.screenshot({ path: 'docs/screenshots/attendance/count-form-phone.png', fullPage: true });

	// A special meeting, counted under Other.
	await page.getByRole('radio', { name: /^Other/ }).check();
	await page.getByLabel('Name of the meeting').fill('Youth rally (test)');
	const total = page.getByLabel('Total here');
	await expect(total).toBeVisible();
	const box = await total.boundingBox();
	expect(box!.height).toBeGreaterThanOrEqual(56);
	await total.fill('57');
	await page.getByLabel(/^Children/).fill('21');
	await page.getByLabel(/^Visitors/).fill('6');
	await page.getByRole('button', { name: /Save the (count|change)/ }).click();
	await expect(page.getByRole('status')).toContainText(/(Saved|Changed): 57 at Youth rally \(test\)/);
	await expect(page.getByTestId('day-count').filter({ hasText: 'Youth rally (test)' })).toContainText('57');
	// Nothing on the page is wider than the phone.
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
	await page.screenshot({ path: 'docs/screenshots/attendance/count-saved-phone.png', fullPage: true });
});

test('the pastor reads the attendance report', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'pastor@example.org');
	await expect(page.getByTestId('last-sunday')).toContainText('Last Sunday:');
	await page.goto('/attendance/report');
	await page.waitForLoadState('networkidle');
	await expect(page.getByRole('heading', { name: 'Attendance report', level: 1 })).toBeVisible();
	await expect(page.getByTestId('service-row').filter({ hasText: 'Sunday morning' })).toBeVisible();
	await expect(page.getByRole('img', { name: /^Sunday morning: \d+ counts/ })).toBeVisible();
	// Sort the summary by the year average.
	await page.getByRole('button', { name: 'Year average' }).click();
	await expect(page).toHaveURL(/sort=avgYear/);
	await page.screenshot({ path: 'docs/screenshots/attendance/report.png', fullPage: true });
});
