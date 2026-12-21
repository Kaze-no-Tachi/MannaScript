/**
 * Polish pass 2 (prompts/polish-pass-2.md), against the demo church: one action in one place, Add links
 * instead of "None", dialogs and forms that keep what you typed, a sidebar that fits, a 404 inside the
 * layout, and lists that read on a phone. Layout checks run at a desktop size and at 400px wide.
 * Screenshots: docs/screenshots/polish-2/.
 */
import { test, expect, type Page } from '@playwright/test';

const PASSWORD = 'demo-password-1';
const SHOTS = 'docs/screenshots/polish-2';

async function signIn(page: Page, email: string) {
	await page.context().clearCookies();
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}
async function settle(page: Page, url: string) {
	await page.goto(url);
	await page.waitForLoadState('networkidle');
}

test.describe.configure({ mode: 'serial' });

test('household page: one Add a person, one Edit, each group once, Add links instead of None', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await signIn(page, 'clerk@example.org');
	const h = await (await page.request.post('/api/v1/households', { data: { name: 'Onceplace household' } })).json();
	const mk = async (firstName: string, role: string) => (await (await page.request.post('/api/v1/people', { data: { firstName, lastName: 'Onceplace', householdId: h.id, householdRole: role } })).json()).id as string;
	const a = await mk('Caleb', 'head');
	const b = await mk('Martha', 'spouse');
	const g = await (await page.request.post('/api/v1/groups', { data: { name: 'Onceplace choir', kind: 'ministry' } })).json();
	for (const id of [a, b]) expect((await page.request.post(`/api/v1/groups/${g.id}/members`, { data: { personId: id } })).status()).toBe(201);

	await settle(page, `/households/${h.id}`);
	await expect(page.getByRole('button', { name: 'Add a person' })).toHaveCount(1);
	await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(1);
	await expect(page.getByRole('region', { name: 'Address and phone' }).getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
	await expect(page.getByText('Onceplace choir: Caleb, Martha')).toBeVisible();
	await expect(page.getByText('None', { exact: true })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Add a home phone' })).toBeVisible();
	// The Tags card does not say its empty state twice.
	await expect(page.getByRole('region', { name: 'Tags' }).getByText('None', { exact: true })).toHaveCount(0);
	await page.screenshot({ path: `${SHOTS}/household.png`, fullPage: true });

	// The Add link opens Edit at the right field; Escape after typing asks first, Keep editing is the default.
	await expect(async () => {
		await page.getByRole('button', { name: 'Add a home phone' }).click();
		await expect(page.getByRole('dialog', { name: 'Edit household' })).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await expect(page.getByLabel('Home phone')).toBeFocused();
	await page.getByLabel('Home phone').fill('812-555-0190');
	await page.keyboard.press('Escape');
	await expect(page.getByRole('alertdialog').getByText('Discard your changes?')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Keep editing' })).toBeFocused();
	await page.getByRole('button', { name: 'Keep editing' }).click();
	await expect(page.getByLabel('Home phone')).toHaveValue('812-555-0190');
	// Enter in a single-line field saves.
	await page.getByLabel('Home phone').press('Enter');
	await expect(page.getByRole('dialog', { name: 'Edit household' })).toBeHidden();
	await expect(page.getByRole('region', { name: 'Address and phone' })).toContainText('812-555-0190');
	// Discard closes without saving.
	await page.getByRole('region', { name: 'Address and phone' }).getByRole('button', { name: 'Edit', exact: true }).click();
	await page.getByLabel('Home phone').fill('000');
	await page.getByRole('dialog', { name: 'Edit household' }).getByRole('button', { name: 'Close' }).click();
	await page.getByRole('button', { name: 'Discard' }).click();
	await expect(page.getByRole('dialog', { name: 'Edit household' })).toBeHidden();
	await expect(page.getByRole('region', { name: 'Address and phone' })).toContainText('812-555-0190');
});

test('leaving a full-page form with unsaved typing asks first', async ({ page }) => {
	await signIn(page, 'clerk@example.org');
	const p = await (await page.request.post('/api/v1/people', { data: { firstName: 'Leaveme', lastName: 'Notyet' } })).json();
	await settle(page, `/members/${p.id}/edit`);
	await page.getByLabel('First name').fill('Leavemenot');
	await page.getByRole('link', { name: 'Back to Leaveme Notyet' }).click();
	await expect(page.getByRole('heading', { name: 'Discard your changes?' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Keep editing' })).toBeFocused();
	await page.getByRole('button', { name: 'Keep editing' }).click();
	await expect(page).toHaveURL(/\/edit$/);
	await expect(page.getByLabel('First name')).toHaveValue('Leavemenot');
	await page.getByRole('link', { name: 'Back to Leaveme Notyet' }).click();
	await page.getByRole('button', { name: 'Discard' }).click();
	await expect(page).toHaveURL(new RegExp(`/members/${p.id}$`));
});

test('follow-up: one Print visit sheets, Assign in place, due dates in words; dashboard cards list names', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await signIn(page, 'clerk@example.org');
	const late = await (await page.request.post('/api/v1/people', { data: { firstName: 'Duelate', lastName: 'Followup', nonMemberStatus: 'visitor', firstVisitDate: '2026-01-04' } })).json();
	const due = new Date(Date.now() - 3 * 86_400_000);
	const iso = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`;
	expect((await page.request.patch(`/api/v1/people/${late.id}/follow-up`, { data: { nextStep: 'Call', nextStepDue: iso } })).status()).toBe(200);

	await settle(page, '/visitation/follow-up');
	await expect(page.getByRole('button', { name: 'Print visit sheets' })).toHaveCount(1);
	const row = page.getByRole('region', { name: 'Overdue' }).getByRole('row').filter({ hasText: 'Duelate Followup' });
	await expect(row.getByText('3 days late')).toBeVisible();
	await expect(row.getByText('Nobody')).toHaveCount(0);
	await expect(async () => {
		await row.getByRole('button', { name: 'Assign' }).click();
		await expect(row.getByLabel('Assign Duelate Followup to')).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	// Type-ahead over everyone who can be assigned; visitation workers first.
	await row.getByLabel('Assign Duelate Followup to').fill('Soul');
	await row.getByRole('listbox', { name: 'Choose who' }).getByRole('button', { name: /^Demo Soul-winner/ }).click();
	await row.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('region', { name: 'Overdue' }).getByRole('row').filter({ hasText: 'Duelate Followup' })).toContainText('Demo Soul-winner');
	await page.screenshot({ path: `${SHOTS}/follow-up.png`, fullPage: true });

	await settle(page, '/');
	for (const card of ['stale', 'saved']) {
		const c = page.locator(`[data-card="${card}"]`);
		const n = Number(await c.getAttribute('data-count'));
		if (n > 0) await expect(c.getByRole('link', { name: `See all ${n}` })).toBeVisible();
		else await expect(c.locator('p.muted')).toBeVisible();
	}
	await page.screenshot({ path: `${SHOTS}/dashboard.png`, fullPage: true });
});

test('Record a gift: Save and the running total stay in view at laptop height', async ({ page }) => {
	await page.setViewportSize({ width: 1366, height: 700 });
	await signIn(page, 'treasurer@example.org');
	await settle(page, '/giving/offerings');
	const dlg = page.getByRole('dialog', { name: /Record a gift/ });
	await expect(async () => {
		if (!(await dlg.isVisible())) await page.getByRole('button', { name: 'Record a gift' }).click();
		await expect(dlg).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	const save = dlg.getByRole('button', { name: 'Save gift' });
	await expect(save).toBeInViewport();
	await expect(dlg.getByText(/^Total \$0\.00$/)).toBeInViewport();
	await page.screenshot({ path: `${SHOTS}/record-gift.png` });
});

test('"/" finds the search box, and textareas fit their text', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await signIn(page, 'treasurer@example.org');
	await settle(page, '/giving/statements');
	for (const ta of await page.locator('textarea').all()) {
		const fits = await ta.evaluate((el) => (el as HTMLTextAreaElement).scrollHeight <= (el as HTMLTextAreaElement).clientHeight + 2);
		expect(fits).toBe(true);
	}
	await settle(page, '/giving');
	await page.locator('main h1').click();
	await page.keyboard.press('/');
	await expect(page.getByLabel('Search giving units')).toBeFocused();
});

test('Reports: the export is a one-line link, and the report table stays narrow', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await signIn(page, 'clerk@example.org');
	await settle(page, '/reports');
	await expect(page.getByRole('link', { name: 'Download my data' })).toBeVisible();
	await expect(page.getByRole('link', { name: /Export everything/ })).toHaveCount(0);
	const table = page.locator('table.report').first();
	expect((await table.boundingBox())!.width).toBeLessThanOrEqual(562);
	await page.screenshot({ path: `${SHOTS}/reports.png`, fullPage: true });
});

test('sidebar: every group fits at laptop height, only the current one open', async ({ page }) => {
	await signIn(page, 'admin@example.org');
	for (const size of [{ width: 1568, height: 774 }, { width: 1280, height: 768 }]) {
		await page.setViewportSize(size);
		await settle(page, '/members');
		const nav = page.getByRole('navigation', { name: 'Main' });
		for (const label of ['People', 'Church book', 'Visitation', 'Reports', 'Settings']) {
			// A closed group may carry its badge ("Settings 9 waiting").
			const link = nav.getByRole('link', { name: new RegExp(`^${label}( \\S+ waiting| needs attention)?$`) });
			await expect(link).toBeInViewport();
		}
		await expect(nav.getByRole('link', { name: 'Church roll' })).toBeHidden();
	}
	await page.locator('aside').screenshot({ path: `${SHOTS}/sidebar-768.png` });
});

test('a 404 inside the layout, and short paths redirect', async ({ page }) => {
	await signIn(page, 'clerk@example.org');
	await settle(page, '/no-such-page-here');
	await expect(page.getByRole('heading', { name: "That page doesn't exist." })).toBeVisible();
	await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
	await expect(page.getByLabel('Search people', { exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Back to the dashboard' })).toBeVisible();
	await page.screenshot({ path: `${SHOTS}/not-found.png` });
	for (const [from, to] of [['/visits', '/visitation/follow-up'], ['/visitation', '/visitation/follow-up'], ['/people', '/members']]) {
		await page.goto(from);
		await expect(page).toHaveURL(new RegExp(`${to}$`));
	}
});

test('directory: City, ST ZIP stays together; Include visitors shows its state', async ({ page }) => {
	await signIn(page, 'clerk@example.org');
	for (const width of [1440, 400]) {
		await page.setViewportSize({ width, height: 900 });
		await settle(page, '/directory');
		const keep = page.locator('.addr .keep').first();
		expect(await keep.evaluate((el) => getComputedStyle(el).whiteSpace)).toBe('nowrap');
		const box = await keep.boundingBox();
		expect(box!.height).toBeLessThan(30);
		const toggle = page.getByTestId('include-visitors');
		await expect(toggle).toHaveAttribute('aria-checked', 'false');
		await toggle.click();
		await expect(page).toHaveURL(/visitors=1/);
		await expect(page.getByTestId('include-visitors')).toHaveAttribute('aria-checked', 'true');
	}
	await page.screenshot({ path: `${SHOTS}/directory-400.png` });
});

test('people lists stack on a phone: name and status on one line, the status on screen', async ({ page }) => {
	await page.setViewportSize({ width: 400, height: 860 });
	await signIn(page, 'clerk@example.org');
	for (const [url, name] of [['/members', 'members'], ['/visitors', 'visitors'], ['/households', 'households'], ['/visitation/follow-up', 'follow-up']] as const) {
		await settle(page, url);
		const row = page.locator('table.t-stack tbody tr').first();
		await expect(row).toBeVisible();
		expect(await row.evaluate((el) => getComputedStyle(el).display)).toBe('grid');
		const rb = (await row.boundingBox())!;
		expect(rb.x + rb.width).toBeLessThanOrEqual(400);
		const status = row.locator('.c-status');
		if (await status.count()) {
			const sb = await status.first().boundingBox();
			if (sb) expect(sb.x + sb.width).toBeLessThanOrEqual(400);
		}
		await page.screenshot({ path: `${SHOTS}/${name}-400.png` });
	}
});
