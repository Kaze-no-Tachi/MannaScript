/**
 * Settings, Go live: the readiness checklist and removing the demo church. Named to run last: it removes
 * the demo data every other spec signs in with and reads.
 */
import { test, expect, type Page } from '@playwright/test';

const DEMO_NAMES = /Sampleton|Demoford|Testwell|Mockley|Fauxberg|Fictionson|Pretendworth|Dummyfield|Notreal|Inventon|Madeupson|Seedwell|Fixturely|Exampleton|Mockingdale|Loremson|Ipsumford|Figmentine|Phantomly|Simulacre|Fablesworth|Storybook|Lookalike|Lessonford|Primerton|Classworth|Rollbook|Chapterly|\(sample\)/;

async function signIn(page: Page, email: string, password = 'demo-password-1') {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test('the checklist flags SEED_DEMO, and the demo church is removed after the short name is typed', async ({ page, browser }) => {
	test.setTimeout(240_000);
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'admin@example.org');
	await page.goto('/settings');
	await page.getByRole('link', { name: /^Go live/ }).first().click();
	await expect(page).toHaveURL(/\/settings\/go-live$/);
	await expect(page.getByRole('heading', { level: 1, name: 'Go live' })).toBeVisible();

	const checklist = page.getByRole('list', { name: 'Readiness checklist' });
	await expect(checklist.locator('[data-key="seed_demo"]')).toHaveAttribute('data-status', 'stop');
	await expect(checklist.locator('[data-key="seed_demo"]')).toContainText('SEED_DEMO is on');
	await expect(checklist.locator('[data-key="demo"]')).toHaveAttribute('data-status', 'stop');
	await expect(page.getByTestId('demo-counts')).toContainText(/[\d,]+ households, [\d,]+ people, [\d,]+ gifts/);
	// Signed in with a demo account: the removal is refused until a real administrator signs in.
	await expect(page.getByRole('alert').filter({ hasText: 'signed in with a demo account' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Remove the demo data' })).toBeDisabled();
	await page.screenshot({ path: 'docs/screenshots/go-live/checklist.png', fullPage: true });

	// The office's own administrator.
	const made = await page.request.post('/api/v1/users', { data: { name: 'Office Administrator', email: 'office@go-live.test', password: 'office-password-1', roleKeys: ['administrator'] } });
	expect(made.status()).toBe(201);

	const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
	const office = await ctx.newPage();
	await signIn(office, 'office@go-live.test', 'office-password-1');
	await office.goto('/settings/go-live');
	await expect(office.getByRole('alert').filter({ hasText: 'signed in with a demo account' })).toHaveCount(0);

	// Earlier specs made real records that touch demo ones. Choose one on the page, the rest through the API.
	const first = office.locator('.conflict').first();
	if (await first.count()) {
		await first.getByRole('radio').last().check();
		await office.waitForLoadState('networkidle');
	}
	for (let i = 0; i < 20; i++) {
		const r = await office.request.get('/api/v1/go-live');
		const conflicts = (await r.json()).dryRun.conflicts as { id: string; choice: string | null; options: { value: string }[] }[];
		const open = conflicts.filter((c) => !c.choice);
		if (!open.length) break;
		const put = await office.request.put('/api/v1/go-live/choices', { data: { choices: open.map((c) => ({ id: c.id, choice: 'remove' })) } });
		expect(put.status()).toBe(200);
	}
	await office.reload();
	await office.waitForLoadState('networkidle');

	await office.getByRole('button', { name: 'Remove the demo data' }).click();
	const dialog = office.getByRole('dialog', { name: 'Remove the demo data' });
	const shortName = (await dialog.locator('label[for="typed"] strong').textContent())!.trim();
	const submit = dialog.getByRole('button', { name: 'Back up and remove' });
	await expect(submit).toBeDisabled();
	await dialog.getByLabel(/to confirm/).fill('Not the name');
	await expect(submit).toBeDisabled();
	await dialog.getByLabel(/to confirm/).fill(shortName);
	await expect(submit).toBeEnabled();
	await submit.click();
	await expect(office.getByTestId('demo-removed')).toContainText('Demo data removed', { timeout: 120_000 });
	await expect(office.getByTestId('demo-removed')).toContainText('pre-go-live');
	await expect(office.locator('[data-key="demo"]')).toHaveAttribute('data-status', 'ok');
	await office.screenshot({ path: 'docs/screenshots/go-live/removed.png', fullPage: true });

	// The dashboard and the lists have no demo names left.
	await office.goto('/');
	await office.waitForLoadState('networkidle');
	await expect(office.locator('main')).not.toContainText(DEMO_NAMES);
	for (const path of ['/members', '/visitors', '/households']) {
		await office.goto(path);
		await office.waitForLoadState('networkidle');
		for (const table of await office.locator('main table').all()) await expect(table, path).not.toContainText(DEMO_NAMES);
	}
	// The demo accounts are gone, and with them the demo administrator's session.
	expect((await page.request.get('/api/v1/me')).status()).toBe(401);
	await ctx.close();
});
