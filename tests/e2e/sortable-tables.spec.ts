/**
 * Sortable tables (sortable-tables.md): click a header twice and the order and aria-sort follow; a reload
 * keeps the sort (it is in the URL, and remembered per browser); stacked lists have a "Sort by" select at
 * 400px. Members, Follow-up, Offerings and Statements, against the demo church.
 */
import { test, expect, type Page, type Locator } from '@playwright/test';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

async function settle(page: Page, url: string) {
	await page.goto(url);
	await page.waitForLoadState('networkidle');
}

/** The text of one column (by its header's label) in each body row. */
async function column(table: Locator, header: string): Promise<string[]> {
	return table.evaluate((t, label) => {
		const ths = [...t.querySelectorAll('thead tr:first-child > th')];
		const i = ths.findIndex((th) => (th.textContent ?? '').replace(/, sorted (ascending|descending)/, '').trim() === label);
		if (i < 0) throw new Error('no column ' + label);
		return [...t.querySelectorAll('tbody tr')]
			.filter((tr) => tr.children.length === ths.length)
			.map((tr) => ((tr.children[i] as HTMLElement).innerText ?? '').split('\n')[0].trim());
	}, header);
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const money = (s: string) => (s ? Number(s.replace(/[^0-9.-]/g, '')) : null);
const lastFirst = (s: string) => {
	const p = s.split(/\s+/);
	return `${p.at(-1)} ${p.slice(0, -1).join(' ')}`;
};
function sortedText(v: string[], dir: 'asc' | 'desc', key: (s: string) => string = (s) => s) {
	const filled = v.filter(Boolean).sort((a, b) => collator.compare(key(a), key(b)) * (dir === 'asc' ? 1 : -1));
	return [...filled, ...v.filter((x) => !x)];
}
function sortedNum(v: string[], dir: 'asc' | 'desc') {
	const n = v.map(money);
	const filled = n.filter((x): x is number => x !== null).sort((a, b) => (dir === 'asc' ? a - b : b - a));
	return [...filled, ...n.filter((x) => x === null)];
}

/** The header button, whatever its current sort state says after the label. */
const header = (table: Locator, label: string) => table.locator('thead th').filter({ has: table.page().getByRole('button', { name: new RegExp(`^${label}(,|$)`) }) }).first();

async function clickTwice(page: Page, table: Locator, label: string, check: (dir: 'asc' | 'desc') => Promise<void>) {
	const th = header(table, label);
	await expect(async () => {
		await th.getByRole('button').click();
		await expect(th).toHaveAttribute('aria-sort', 'ascending', { timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await expect(th.getByRole('button', { name: `${label}, sorted ascending` })).toBeVisible();
	await check('asc');
	await th.getByRole('button').click();
	await expect(th).toHaveAttribute('aria-sort', 'descending');
	await check('desc');
	// In the URL, so a reload (or a shared link) keeps it.
	await expect(page).toHaveURL(/[?&]dir=desc/);
	await page.reload();
	await page.waitForLoadState('networkidle');
	await expect(header(table, label)).toHaveAttribute('aria-sort', 'descending');
	await check('desc');
}

test('Members: sort by household twice, kept on reload and remembered; Sort by at 400px', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'clerk@example.org');
	await settle(page, '/members');
	const table = page.locator('table.t-stack');
	// The default order is by name, and the header says so.
	await expect(header(table, 'Name')).toHaveAttribute('aria-sort', 'ascending');
	await expect(page.getByRole('button', { name: 'Reset sort' })).toHaveCount(0);
	await clickTwice(page, table, 'Household', async (dir) => {
		const v = await column(table, 'Household');
		expect(v.length).toBeGreaterThan(3);
		expect(v).toEqual(sortedText(v, dir));
	});
	// Remembered per browser: the bare address comes back sorted.
	await settle(page, '/members');
	await expect(page).toHaveURL(/sort=household/);
	await expect(header(table, 'Household')).toHaveAttribute('aria-sort', 'descending');
	// Reset only shows for a non-default sort, and puts it back.
	await page.getByRole('button', { name: 'Reset sort' }).click();
	await expect(header(table, 'Name')).toHaveAttribute('aria-sort', 'ascending');
	await expect(page).not.toHaveURL(/sort=/);
	await expect(page.getByRole('button', { name: 'Reset sort' })).toHaveCount(0);

	// Phone width: the headers are hidden, the Sort by select does the same job.
	await page.setViewportSize({ width: 400, height: 860 });
	await page.getByLabel('Sort by').selectOption({ label: 'Name, descending' });
	await expect(page).toHaveURL(/sort=name&dir=desc/);
	const names = await table.locator('tbody tr .c-name a.name').allInnerTexts();
	expect(names.length).toBeGreaterThan(3);
	expect(names).toEqual(sortedText(names, 'desc', lastFirst));
	await page.getByRole('button', { name: 'Reset sort' }).click();
});

test('Follow-up: one sort for every section, by due date by default; Sort by at 400px', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'clerk@example.org');
	// Two overdue people whose names sort differently from their due dates.
	const day = (n: number) => {
		const d = new Date(Date.now() - n * 86_400_000);
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	};
	for (const [first, last, late] of [['Abel', 'Zorbaugh', 5], ['Zelda', 'Abernathy', 2]] as const) {
		const p = await (await page.request.post('/api/v1/people', { data: { firstName: first, lastName: last, nonMemberStatus: 'visitor', firstVisitDate: '2026-11-01' } })).json();
		expect((await page.request.patch(`/api/v1/people/${p.id}/follow-up`, { data: { nextStep: 'Call', nextStepDue: day(late) } })).status()).toBe(200);
	}
	await settle(page, '/visitation/follow-up');
	const overdue = page.getByRole('region', { name: 'Overdue' }).locator('table');
	// The default: by due date, and the screen reader hears it.
	await expect(overdue.getByRole('button', { name: 'Due, sorted ascending' })).toBeVisible();
	await clickTwice(page, overdue, 'Name', async (dir) => {
		const v = await column(overdue, 'Name');
		expect(v.length).toBeGreaterThan(1);
		expect(v).toEqual(sortedText(v, dir, lastFirst));
		// Every section follows the same choice.
		for (const th of await page.locator('table.t-stack thead th[aria-sort]').filter({ hasText: 'Name' }).all()) await expect(th).toHaveAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending');
	});
	await page.getByRole('button', { name: 'Reset sort' }).click();
	await expect(overdue.getByRole('button', { name: 'Due, sorted ascending' })).toBeVisible();

	await page.setViewportSize({ width: 400, height: 860 });
	await page.getByLabel('Sort by').selectOption({ label: 'Name, ascending' });
	await expect(page).toHaveURL(/sort=name&dir=asc/);
	const names = await page.getByRole('region', { name: 'Overdue' }).locator('tbody tr .c-name a').allInnerTexts();
	expect(names).toEqual(sortedText(names, 'asc', lastFirst));
	await page.getByRole('button', { name: 'Reset sort' }).click();
});

test('Offerings and Statements: money sorts as numbers, both ways, and a reload keeps it', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'treasurer@example.org');
	// Offerings with different totals (a fresh test database may have none).
	const funds = await (await page.request.get('/api/v1/funds')).json();
	const fundId = (Array.isArray(funds) ? funds : funds.funds)[0].id as string;
	for (const [label, cash] of [['Sort check A (e2e)', 1250], ['Sort check B (e2e)', 99], ['Sort check C (e2e)', 100000]] as const) {
		const b = await page.request.post('/api/v1/batches', { data: { batchDate: '2026-12-13', label, expectedCashCents: cash, expectedCheckCents: 0 } });
		expect(b.status()).toBe(201);
		const id = (await b.json()).id as string;
		expect((await page.request.post(`/api/v1/batches/${id}/entries`, { data: { anonymous: true, method: 'cash', gifts: [{ fundId, amountCents: cash }] } })).status()).toBe(201);
	}
	await settle(page, '/giving/offerings');
	const offerings = page.locator('table.t').first();
	await clickTwice(page, offerings, 'Total', async (dir) => {
		const v = await column(offerings, 'Total');
		expect(v.length).toBeGreaterThan(1);
		expect(v.map(money)).toEqual(sortedNum(v, dir));
	});
	await page.getByRole('button', { name: 'Reset sort' }).click();

	// Two statement runs at least, so the list has something to order.
	for (let i = 0; i < 2; i++) expect((await page.request.post('/api/v1/statement-runs', { data: { year: 2026 } })).status()).toBe(201);
	await settle(page, '/giving/statements');
	const runs = page.locator('table.t').first();
	// Newest first by default.
	await expect(header(runs, 'Run')).toHaveAttribute('aria-sort', 'descending');
	await clickTwice(page, runs, 'Statements', async (dir) => {
		const v = await column(runs, 'Statements');
		expect(v.length).toBeGreaterThan(1);
		expect(v.map(money)).toEqual(sortedNum(v, dir));
	});
	await page.getByRole('button', { name: 'Reset sort' }).click();
});
