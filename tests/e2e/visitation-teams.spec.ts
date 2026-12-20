/**
 * Visitation teams, end to end against the demo church on a phone-sized screen: the soul-winner records a
 * visit from My visits; a leader sends a visit link to a worker without an account, the worker reports a
 * visit from the link, and the leader approves it. Screenshots in light and dark go to
 * docs/screenshots/visitation/.
 */
import { test, expect, type Page, type Browser } from '@playwright/test';
import { pdfLinks } from '../helpers/pdfText';

const PASSWORD = 'demo-password-1';
const PHONE = { width: 390, height: 844 };
const SHOTS = 'docs/screenshots/visitation';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

function todayIso() {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function shots(page: Page, name: string) {
	for (const theme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: theme });
		await page.screenshot({ path: `${SHOTS}/${name}-${theme}.png`, fullPage: true });
	}
	await page.emulateMedia({ colorScheme: 'light' });
}

/** A visitor assigned to a worker, due today, made through the API as the clerk. */
async function visitorFor(browser: Browser, last: string, pick: (w: { id: string; name: string; userId: string | null }) => boolean) {
	const ctx = await browser.newContext();
	const clerk = await ctx.newPage();
	await signIn(clerk, 'clerk@example.org');
	const made = await clerk.request.post('/api/v1/people', { data: { firstName: 'Ruth', lastName: last, nonMemberStatus: 'visitor', firstVisitDate: '2026-12-06', mobilePhone: '812-555-0177', address1: '40 Example Lane', city: 'Sampletown', state: 'IN', postalCode: '47720' } });
	expect(made.status()).toBe(201);
	const person = (await made.json()).id as string;
	const { workers } = await (await clerk.request.get('/api/v1/visitation/workers')).json();
	const worker = workers.find(pick);
	expect(worker, 'a matching visitation worker in the demo church').toBeTruthy();
	const r = await clerk.request.patch(`/api/v1/people/${person}/follow-up`, { data: { assignee: `person:${worker.id}`, nextStep: 'Visit Tuesday night', nextStepDue: todayIso() } });
	expect(r.status()).toBe(200);
	await ctx.close();
	return { person, worker };
}

test.describe.configure({ mode: 'serial' });

test('the soul-winner records a visit from My visits on a phone', async ({ browser }) => {
	const last = 'Mobilewright';
	await visitorFor(browser, last, (w) => w.name === 'Demo Soul-winner');

	const ctx = await browser.newContext({ viewport: PHONE });
	const phone = await ctx.newPage();
	await signIn(phone, 'visitation@example.org');
	// The Visitation team alone lands on My visits.
	await expect(phone).toHaveURL(/\/visits\/mine$/);
	await expect(phone.getByRole('heading', { name: 'My visits' })).toBeVisible();
	const stop = phone.getByTestId('stop').filter({ hasText: `Ruth ${last}` });
	await expect(stop).toHaveCount(1);
	await expect(stop.getByRole('link', { name: 'Directions' })).toBeVisible();
	await expect(stop.getByRole('link', { name: /Call/ })).toHaveAttribute('href', 'tel:8125550177');
	await shots(phone, 'my-visits');

	await stop.getByRole('link', { name: 'Record visit' }).click();
	await expect(phone.getByRole('heading', { name: 'Record a visit' })).toBeVisible();
	await phone.waitForLoadState('networkidle');
	// Today and me are filled in.
	await expect(phone.getByLabel('Date')).toHaveValue(todayIso());
	await expect(phone.getByText('Demo Soul-winner (me)')).toBeVisible();
	await expect(async () => {
		await phone.getByLabel('Visited', { exact: true }).check();
		await expect(phone.getByLabel('Visited', { exact: true })).toBeChecked({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await phone.getByLabel('Done for now: no next step').check();
	await phone.getByRole('button', { name: 'Save visit' }).click();
	await phone.waitForURL((u) => u.pathname === '/visits/mine');
	await expect(phone.getByTestId('stop').filter({ hasText: `Ruth ${last}` })).toHaveCount(0);
	await ctx.close();
});

test('a worker without an account reports from a visit link; the leader approves it', async ({ browser }) => {
	const last = 'Linkwright';
	const { worker } = await visitorFor(browser, last, (w) => !w.userId);

	// The leader makes the link from their own phone.
	const leadCtx = await browser.newContext({ viewport: PHONE });
	const lead = await leadCtx.newPage();
	await signIn(lead, 'visitation@example.org');
	await lead.goto('/visitation/links');
	await lead.waitForLoadState('networkidle');
	await expect(async () => {
		await lead.getByLabel('Worker').fill(worker.name.split(' ').at(-1)!);
		await lead.getByRole('listbox', { name: 'Choose who' }).getByRole('button', { name: new RegExp(`^${worker.name}`) }).first().click({ timeout: 2000 });
		await expect(lead.getByRole('checkbox', { name: new RegExp(`Ruth ${last}`) })).toBeChecked({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await lead.getByRole('button', { name: 'Make the link' }).click();
	const made = lead.getByTestId('link-made');
	await expect(made).toBeVisible();
	await expect(made.getByLabel('QR code for the link')).toBeVisible();
	const url = (await made.locator('code').textContent())!.trim();
	expect(url).toMatch(/\/v\/[A-Za-z0-9_-]{43}$/);
	await shots(lead, 'send-visit-link');

	// The worker, signed in to nothing, on their phone.
	const workCtx = await browser.newContext({ viewport: PHONE });
	const work = await workCtx.newPage();
	await work.goto(new URL(url).pathname);
	await expect(work.getByRole('heading', { name: 'Your visits' })).toBeVisible();
	const stop = work.getByTestId('link-stop').filter({ hasText: `Ruth ${last}` });
	await expect(stop).toHaveCount(1);
	await shots(work, 'visit-link');
	await work.waitForLoadState('networkidle');
	await expect(async () => {
		const open = stop.getByRole('button', { name: 'Report this visit' });
		if (await open.isVisible()) await open.click();
		await expect(stop.getByLabel('Visited', { exact: true })).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await stop.getByLabel('Visited', { exact: true }).check();
	await stop.getByLabel('Invited to church').check();
	await stop.getByLabel('Note').fill('Glad to see us (sample).');
	await stop.getByRole('button', { name: 'Send report' }).click();
	await expect(stop.getByTestId('report-sent')).toBeVisible();
	// Nothing else opens from here.
	await work.goto('/visitors');
	await expect(work).toHaveURL(/\/sign-in/);
	await workCtx.close();

	// The leader reviews and approves.
	await lead.goto('/visitation/reports');
	await lead.waitForLoadState('networkidle');
	const rep = lead.getByTestId('pending-report').filter({ hasText: `Ruth ${last}` });
	await expect(rep).toHaveCount(1);
	await expect(rep).toContainText('Glad to see us (sample).');
	await shots(lead, 'reports-to-review');
	await rep.getByRole('button', { name: 'Approve' }).click();
	await expect(lead.getByText(`Recorded the visit to Ruth ${last}.`)).toBeVisible();
	await expect(lead.getByTestId('pending-report').filter({ hasText: `Ruth ${last}` })).toHaveCount(0);
	await leadCtx.close();
});

test('a printed visit sheet: its QR code opens a visit link, the report waits for the leader', async ({ browser }) => {
	const last = 'Printwell';
	const { person } = await visitorFor(browser, last, (w) => w.name === 'Demo Soul-winner');
	const leadCtx = await browser.newContext();
	const lead = await leadCtx.newPage();
	await signIn(lead, 'visitation@example.org');
	// Print from the follow-up list: the dialog asks until when the QR codes work.
	await lead.goto('/visitation/follow-up');
	await lead.waitForLoadState('networkidle');
	await expect(async () => {
		await lead.getByRole('button', { name: 'Print visit sheets' }).click();
		await expect(lead.getByLabel('QR codes work until')).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	const pdf = await lead.request.post('/api/v1/visit-sheets', { data: { people: person } });
	expect(pdf.status()).toBe(200);
	const [url] = await pdfLinks(await pdf.body());
	expect(url).toMatch(/\/v\/[A-Za-z0-9_-]{43}$/);

	// Scanned by someone with no account.
	const ctx = await browser.newContext({ viewport: PHONE });
	const work = await ctx.newPage();
	await work.goto(new URL(url).pathname);
	const stop = work.getByTestId('link-stop').filter({ hasText: `Ruth ${last}` });
	await expect(stop).toHaveCount(1);
	// Nothing pastoral and no giving on the page.
	await expect(work.locator('body')).not.toContainText(/pastoral|giving|contribution/i);
	await work.waitForLoadState('networkidle');
	await expect(async () => {
		const open = stop.getByRole('button', { name: 'Report this visit' });
		if (await open.isVisible()) await open.click();
		await expect(stop.getByLabel('Visited', { exact: true })).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await stop.getByLabel('Visited', { exact: true }).check();
	await stop.getByRole('button', { name: 'Send report' }).click();
	await expect(stop.getByTestId('report-sent')).toBeVisible();
	await ctx.close();

	await lead.goto('/visitation/reports');
	await expect(lead.getByTestId('pending-report').filter({ hasText: `Ruth ${last}` })).toHaveCount(1);
	// The leader sees the printed link among the working ones.
	await lead.goto('/visitation/links');
	await expect(lead.getByText(/Printed sheets, \w+day/).first()).toBeVisible();
	await leadCtx.close();
});

