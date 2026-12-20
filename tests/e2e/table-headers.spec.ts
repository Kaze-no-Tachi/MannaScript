/**
 * Table headers line up with their columns (sortable-tables.md, part 0). The stacked-on-phones lists once
 * shared the class name of the global .stack layout utility, which turned the table into a flex column.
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

test('at 1280px each header cell starts where its column does', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'clerk@example.org');
	for (const url of ['/visitation/follow-up', '/members', '/visitors', '/households']) {
		await page.goto(url);
		await page.waitForLoadState('networkidle');
		const tables = page.locator('table.t');
		const n = await tables.count();
		expect(n, url).toBeGreaterThan(0);
		for (let t = 0; t < n; t++) {
			const offsets = await tables.nth(t).evaluate((table) => {
				const head = [...table.querySelectorAll('thead tr:first-child > *')] as HTMLElement[];
				const row = table.querySelector('tbody tr') as HTMLElement | null;
				if (!row) return [];
				const cells = [...row.children] as HTMLElement[];
				if (cells.length !== head.length) return [];
				return head.map((h, i) => Math.abs(h.getBoundingClientRect().left - cells[i].getBoundingClientRect().left));
			});
			for (const d of offsets) expect(d, `${url} table ${t + 1}`).toBeLessThanOrEqual(2);
		}
	}
});
