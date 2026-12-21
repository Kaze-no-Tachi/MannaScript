/**
 * Sunday school (sunday-school.md): the teacher takes the roll on a 400px phone, adds a visitor and sends
 * the report; the superintendent sees the class as reported; the Sunday school report renders on screen
 * and as a PDF with totals. Screenshots in docs/screenshots/sunday-school/.
 */
import { test, expect, type Page } from '@playwright/test';

const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const CLASS = 'Junior boys and girls (sample)';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test('a teacher on a phone takes the roll, adds a visitor and sends the report', async ({ page }) => {
	await page.setViewportSize({ width: 400, height: 860 });
	await signIn(page, 'teacher@example.org');
	// The teacher's menu has My class and no Groups.
	await page.goto('/sunday-school/my-class');
	await page.waitForLoadState('networkidle');
	await expect(page.getByRole('heading', { level: 1, name: CLASS })).toBeVisible();
	await expect(page.getByText('For the Sunday school report. The money is counted with the church offering.')).toBeVisible();

	const roll = page.getByRole('list', { name: 'Class roll' });
	const first = roll.getByRole('button').first();
	await expect(first).toBeVisible();
	// Mark the first student present (tap twice if they already were, to show the toggle works).
	if ((await first.getAttribute('aria-pressed')) === 'true') {
		await first.click();
		await expect(first).toHaveAttribute('aria-pressed', 'false');
	}
	await first.click();
	await expect(first).toHaveAttribute('aria-pressed', 'true');

	await page.getByRole('button', { name: 'Add a visitor' }).click();
	const last = `Visitorson${Date.now().toString(36)}`;
	await page.getByLabel('First name').fill('Vic');
	await page.getByLabel('Last name').fill(last);
	await page.getByLabel(/Parent's name/).fill('Paula Parentson');
	await page.getByRole('button', { name: 'Add new visitor' }).click();
	await expect(page.getByText(`Vic ${last} added and marked present.`)).toBeVisible();
	await expect(page.getByRole('list', { name: 'Visitors' }).getByRole('button', { name: new RegExp(`Vic ${last}`) })).toHaveAttribute('aria-pressed', 'true');

	await page.getByLabel('Bibles brought').fill('5');
	await page.getByLabel('Class offering').fill('7.25');
	await page.screenshot({ path: 'docs/screenshots/sunday-school/my-class-phone.png', fullPage: true });
	await page.getByRole('button', { name: 'Send the report' }).click();
	await expect(page.getByText(/^Report for .* sent: \d+ present, 1 visitor\.$/)).toBeVisible();
	// Nothing scrolls sideways on the phone.
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
});

test('the superintendent sees the class as reported, and the report renders with totals', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'superintendent@example.org');
	await page.goto(`/sunday-school/sunday?date=${today}`);
	await page.waitForLoadState('networkidle');
	const row = page.getByRole('row', { name: new RegExp(CLASS.replace(/[()]/g, '\\$&')) });
	await expect(row.getByText('Reported', { exact: true })).toBeVisible();
	await expect(row.getByRole('cell', { name: 'Demo Teacher' })).toBeVisible();
	await page.screenshot({ path: 'docs/screenshots/sunday-school/sunday-report.png', fullPage: true });

	await page.goto(`/sunday-school/report?date=${today}`);
	await page.waitForLoadState('networkidle');
	await expect(page.getByRole('heading', { level: 1, name: 'Sunday school report' })).toBeVisible();
	await expect(page.getByRole('row', { name: /Department total/ }).first()).toBeVisible();
	await page.screenshot({ path: 'docs/screenshots/sunday-school/report.png', fullPage: true });
	const pdf = await page.request.get(`/api/v1/pdf/sunday-school-report?date=${today}`);
	expect(pdf.status()).toBe(200);
	expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');

	await page.goto('/sunday-school');
	await page.waitForLoadState('networkidle');
	for (const dep of ['Nursery', 'Beginners', 'Primary', 'Juniors', 'Teens', 'Adults']) await expect(page.getByRole('heading', { level: 2, name: new RegExp(`^${dep}`) })).toBeVisible();
	await expect(page.getByRole('link', { name: /Men's class \(sample\)/ })).toBeVisible();
	await expect(page.getByRole('link', { name: /Ladies class \(sample\)/ })).toBeVisible();
	await page.screenshot({ path: 'docs/screenshots/sunday-school/classes.png', fullPage: true });

	await page.goto('/sunday-school/promotion');
	await page.waitForLoadState('networkidle');
	await expect(page.getByRole('heading', { level: 1, name: 'Promotion Sunday' })).toBeVisible();
	await page.screenshot({ path: 'docs/screenshots/sunday-school/promotion.png', fullPage: true });
});

test('Departments opens Edit and Add a department, and Cancel goes back to Departments', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'superintendent@example.org');
	await page.goto('/sunday-school');
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: 'Departments', exact: true }).click();
	const departments = page.getByRole('dialog', { name: 'Departments' });
	await expect(departments).toBeVisible();

	// One dialog opening another: the Departments dialog closing must not close the new one.
	await departments.getByRole('button', { name: 'Edit Primary', exact: true }).click();
	const edit = page.getByRole('dialog', { name: 'Edit Primary' });
	await expect(edit).toBeVisible();
	await page.waitForTimeout(300);
	await expect(edit).toBeVisible();
	await expect(edit.getByLabel('Name')).toHaveValue('Primary');
	await expect(departments).toBeHidden();

	await edit.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(edit).toBeHidden();
	await expect(departments).toBeVisible();

	await departments.getByRole('button', { name: 'Add a department', exact: true }).click();
	const add = page.getByRole('dialog', { name: 'Add a department' });
	await expect(add).toBeVisible();
	await page.waitForTimeout(300);
	await expect(add).toBeVisible();
	// Escape closes the dialog itself, which also goes back to Departments.
	await page.keyboard.press('Escape');
	await expect(add).toBeHidden();
	await expect(departments).toBeVisible();
});
