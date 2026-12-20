/**
 * Screenshots for the polish pass (prompts/polish-pass.md), against the demo church at a laptop width.
 * POLISH_SET=before was run on the commit before the polish pass; the default writes the "after" set.
 * Files: docs/screenshots/polish/<set>-<what>.png.
 */
import { test, expect, type Page } from '@playwright/test';

const PASSWORD = 'demo-password-1';
const SET = process.env.POLISH_SET ?? 'after';
const DIR = 'docs/screenshots/polish';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}
const shot = (page: Page, name: string, fullPage = true) => page.screenshot({ path: `${DIR}/${SET}-${name}.png`, fullPage });

async function aMember(page: Page) {
	const r = await page.request.get('/api/v1/people?status=members&limit=50');
	const people = (await r.json()) as { id: string }[];
	expect(people.length).toBeGreaterThan(0);
	return people[0].id;
}

test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1440, height: 900 } });

// The clerk cannot read pastoral notes, so their member page also shows that no locked card appears.
test('clerk: dashboard, sidebar, member page, members, visitors, households', async ({ page }) => {
	await signIn(page, 'clerk@example.org');
	// Make a recent change so the dashboard has one to show.
	const id = await aMember(page);
	await page.request.patch(`/api/v1/people/${id}`, { data: { middleName: 'Polish' } });
	await page.goto('/');
	await page.waitForLoadState('networkidle');
	await shot(page, 'dashboard-clerk');
	await page.locator('aside').screenshot({ path: `${DIR}/${SET}-sidebar-clerk.png` });
	await page.goto(`/members/${id}`);
	await page.waitForLoadState('networkidle');
	await shot(page, 'member-clerk');
	await page.goto('/members');
	await page.waitForLoadState('networkidle');
	await shot(page, 'members', false);
	await page.goto('/visitors');
	await page.waitForLoadState('networkidle');
	await shot(page, 'visitors', false);
	await page.goto('/households');
	await page.waitForLoadState('networkidle');
	await shot(page, 'households', false);
});

test('treasurer: giving pages and offerings', async ({ page }) => {
	await signIn(page, 'treasurer@example.org');
	await page.goto('/');
	await page.waitForLoadState('networkidle');
	await shot(page, 'dashboard-treasurer');
	await page.goto('/giving');
	await page.waitForLoadState('networkidle');
	await shot(page, 'giving-units', false);
	await page.goto('/giving/offerings');
	await page.waitForLoadState('networkidle');
	await shot(page, 'offerings', false);
});
