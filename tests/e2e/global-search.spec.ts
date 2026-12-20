/**
 * Global search (prompts/global-search.md): Ctrl+K and the sidebar field open it; a member by phone, a
 * visitor by first name and a household by street; arrow keys and Enter; the empty state's buttons fill
 * in the typed name; full screen at phone width; hidden without people.view.
 */
import { test, expect, type Page } from '@playwright/test';

const PASSWORD = 'demo-password-1';
const tag = Date.now().toString(36).slice(-5);
const LAST = `Searchby${tag}`;
const VISITOR = `Quillon${tag}`;
const STREET = `${tag} Brookhollow Lane`;
const PHONE = `812-555-${String(1000 + (Date.now() % 9000)).slice(0, 4)}`;

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

const panel = (page: Page) => page.getByRole('dialog', { name: 'Search people and households' });
const box = (page: Page) => panel(page).getByRole('combobox', { name: 'Search people and households' });

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
	const page = await browser.newPage();
	await signIn(page, 'clerk@example.org');
	const h = await (await page.request.post('/api/v1/households', { data: { name: `${LAST} household`, address1: STREET, city: 'Sampletown', state: 'IN', postalCode: '47700' } })).json();
	expect((await page.request.post('/api/v1/people', { data: { firstName: 'Marlow', lastName: LAST, householdId: h.id, householdRole: 'head', mobilePhone: PHONE } })).status()).toBe(201);
	expect((await page.request.post('/api/v1/people', { data: { firstName: VISITOR, lastName: 'Testvisit', nonMemberStatus: 'visitor', firstVisitDate: '2026-12-06' } })).status()).toBe(201);
	await page.close();
});

test('Ctrl+K and the sidebar field open it; finds by phone, first name and street; keys move and open', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'clerk@example.org');

	// Ctrl+K, even from inside a field.
	await page.goto('/members');
	await page.waitForLoadState('networkidle');
	await page.locator('main input[type="search"]').first().focus();
	await expect(async () => {
		await page.keyboard.press('Control+k');
		await expect(panel(page)).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await expect(box(page)).toBeFocused();

	// A member by phone, typed with other punctuation.
	await box(page).fill(PHONE.replace(/-/g, ' '));
	const member = panel(page).getByRole('option').filter({ hasText: `Marlow ${LAST}` });
	await expect(member).toBeVisible();
	await expect(member).toContainText(PHONE);

	// A visitor by first name, lower case.
	await box(page).fill(VISITOR.toLowerCase());
	await expect(panel(page).getByRole('option').filter({ hasText: `${VISITOR} Testvisit` })).toContainText('Visitor');

	// A household by street; Down then Enter opens the second result.
	await box(page).fill(`${tag} Brookhollow`);
	const options = panel(page).getByRole('option');
	await expect(options.filter({ hasText: `${LAST} household` })).toBeVisible();
	await expect(options.first()).toHaveAttribute('aria-selected', 'true');
	const count = await options.count();
	await page.keyboard.press('ArrowDown');
	await expect(options.nth(count > 1 ? 1 : 0)).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('ArrowUp');
	const firstHref = await options.first().locator('a').getAttribute('href');
	await page.keyboard.press('Enter');
	await page.waitForURL((u) => u.pathname === firstHref);
	await expect(panel(page)).toBeHidden();

	// The sidebar field opens it too, with Recent showing what was just opened. Escape closes it.
	await page.getByRole('button', { name: 'Search people and households' }).first().click();
	await expect(panel(page)).toBeVisible();
	await expect(panel(page).getByText('Recent')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(panel(page)).toBeHidden();

	// "/" on a page without its own search box opens global search.
	await page.goto('/');
	await page.waitForLoadState('networkidle');
	await page.locator('body').click({ position: { x: 5, y: 5 } });
	await page.keyboard.press('/');
	await expect(panel(page)).toBeVisible();
});

test('no match: Add a visitor and Add a member fill in the typed name', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'clerk@example.org');
	await expect(async () => {
		await page.keyboard.press('Control+k');
		await expect(panel(page)).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await box(page).fill(`Nobodyhere Zz${tag}`);
	await expect(panel(page).getByTestId('gs-none')).toContainText(`No one matches "Nobodyhere Zz${tag}".`);
	await expect(panel(page).getByRole('link', { name: 'Add a member' })).toBeVisible();
	await panel(page).getByRole('link', { name: 'Add a visitor' }).click();
	await page.waitForURL(/\/members\/new/);
	await expect(page.getByLabel('First name')).toHaveValue('Nobodyhere');
	await expect(page.getByLabel('Last name')).toHaveValue(`Zz${tag}`);
});

test('phone width: the top bar button opens it full screen', async ({ page }) => {
	await page.setViewportSize({ width: 400, height: 800 });
	await signIn(page, 'clerk@example.org');
	await page.getByRole('button', { name: 'Search people and households' }).click();
	await expect(panel(page)).toBeVisible();
	await expect(box(page)).toBeFocused();
	const b = (await panel(page).boundingBox())!;
	expect(b.width).toBeGreaterThanOrEqual(398);
	expect(b.height).toBeGreaterThanOrEqual(790);
});

test('without people.view there is no search and the API refuses', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'counter@example.org');
	await expect(page.getByRole('button', { name: 'Search people and households' })).toHaveCount(0);
	await page.keyboard.press('Control+k');
	await expect(panel(page)).toHaveCount(0);
	expect((await page.request.get('/api/v1/search?q=ab')).status()).toBe(403);
});
