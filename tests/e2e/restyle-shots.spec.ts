/**
 * UI restyle screenshots: each mockup screen's real page in light and dark at 1440px and 390px, saved to
 * docs/screenshots/restyle/. Run with RESTYLE_SHOTS=1 (scripts/test.sh e2e tests/e2e/restyle-shots.spec.ts).
 */
import { test, expect, type Page } from '@playwright/test';

test.skip(!process.env.RESTYLE_SHOTS, 'set RESTYLE_SHOTS=1 to capture the restyle screenshots');
test.describe.configure({ mode: 'serial' });

const OUT = 'docs/screenshots/restyle';
const THEMES = ['light', 'dark'] as const;
const WIDTHS = [1440, 390] as const;

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

async function shoot(page: Page, name: string, go: () => Promise<void>, dialog?: () => Promise<void>) {
	for (const theme of THEMES) {
		await page.emulateMedia({ colorScheme: theme });
		for (const width of WIDTHS) {
			await page.setViewportSize({ width, height: width > 600 ? 1000 : 844 });
			await go();
			await page.waitForLoadState('networkidle');
			await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
			if (dialog) {
				await dialog();
				await page.screenshot({ path: `${OUT}/${name}-${theme}-${width}.png` });
				await page.keyboard.press('Escape');
			} else {
				await page.screenshot({ path: `${OUT}/${name}-${theme}-${width}.png`, fullPage: true });
			}
		}
	}
}

async function openDialog(page: Page, button: string, dialog: string | RegExp) {
	const dlg = page.getByRole('dialog', { name: dialog });
	await expect(async () => {
		if (!(await dlg.isVisible())) await page.getByRole('button', { name: button, exact: true }).first().click();
		await expect(dlg).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
}

test('member, household, person form and dialogs (clerk)', async ({ page }) => {
	await signIn(page, 'clerk@example.org');
	const people = await (await page.request.get('/api/v1/people?q=Sampleton')).json();
	const m = people.find((p: { firstName: string }) => p.firstName === 'Aaron') ?? people[0];
	const person = await (await page.request.get(`/api/v1/people/${m.id}`)).json();
	const householdId = person.householdId ?? person.person?.householdId;
	await shoot(page, 'member', () => page.goto(`/members/${m.id}`).then(() => {}));
	await shoot(page, 'household', () => page.goto(`/households/${householdId}`).then(() => {}));
	await shoot(page, 'person-form', () => page.goto(`/members/${m.id}/edit`).then(() => {}));
	await shoot(page, 'dialog-event', () => page.goto(`/members/${m.id}`).then(() => {}), () => openDialog(page, 'Record an event', 'Record an event'));
	await shoot(page, 'dialog-household', () => page.goto(`/households/${householdId}`).then(() => {}), () => openDialog(page, 'Edit', 'Edit household'));
});

test('giving unit and the record a gift dialog (treasurer)', async ({ page }) => {
	await signIn(page, 'treasurer@example.org');
	const units = await (await page.request.get('/api/v1/giving-units?q=214')).json();
	await shoot(page, 'giving-unit', () => page.goto(`/giving/${units[0].id}`).then(() => {}));
	await shoot(page, 'dialog-gift', () => page.goto(`/giving/${units[0].id}`).then(() => {}), () => openDialog(page, 'Record a gift', 'Record a gift'));
	await shoot(page, 'dashboard-treasurer', () => page.goto('/').then(() => {}));
});

test('church details form (administrator)', async ({ page }) => {
	await signIn(page, 'admin@example.org');
	await shoot(page, 'church-form', () => page.goto('/settings/church').then(() => {}));
	await shoot(page, 'members-list', () => page.goto('/members').then(() => {}));
});

test('sign in', async ({ page }) => {
	await shoot(page, 'sign-in', () => page.goto('/sign-in').then(() => {}));
});
