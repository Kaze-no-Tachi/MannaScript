/**
 * Passes on a 400px phone: an usher who also teaches asks for a link by email, opens it from the mailbox,
 * sets up the phone, takes the class roll, adds a visitor and sends the report; an administrator revokes
 * it in Settings › Passes and the pass closes.
 */
import { test, expect, type Page } from '@playwright/test';
import { readdir, readFile } from 'node:fs/promises';

const PASSWORD = 'demo-password-1';
const BASE = 'http://localhost:4173';
const MAIL_DIR = '/tmp/ms-e2e-mail';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
}

async function linkFor(to: string, since: number) {
	for (let i = 0; i < 100; i++) {
		for (const f of await readdir(MAIL_DIR).catch(() => [] as string[])) {
			if (Number(f.split('-')[0]) < since) continue;
			const m = JSON.parse(await readFile(`${MAIL_DIR}/${f}`, 'utf8'));
			const link = m.to === to && /https?:\/\/\S+\/pass\/in\/[A-Za-z0-9_-]+/.exec(m.text);
			if (link) return new URL(link[0]).pathname;
		}
		await new Promise((r) => setTimeout(r, 100));
	}
	throw new Error('no pass email for ' + to);
}

test('an usher and teacher sets up a phone by email, sends a class report, and an administrator revokes it', async ({ page, browser }) => {
	await signIn(page, 'admin@example.org');
	const stamp = Date.now();
	const email = `pat.passington.${stamp}@example.org`;
	expect((await page.request.patch('/api/v1/settings/email', { data: { host: 'smtp.e2e-pass.test', from: 'office@example.org' } })).ok()).toBe(true);
	// A service right now, so the pass is open (the server runs in this container's time zone).
	const now = new Date();
	const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
	const service = await (await page.request.post('/api/v1/services', { data: { name: `Pass test ${stamp}`, weekday: now.getDay(), time: hhmm } })).json();
	try {
		const person = await (await page.request.post('/api/v1/people', { data: { firstName: 'Pat', lastName: 'Passington', email } })).json();
		expect((await page.request.put(`/api/v1/people/${person.id}/usher`, { data: { usher: true } })).ok()).toBe(true);
		const student = await (await page.request.post('/api/v1/people', { data: { firstName: 'Sam', lastName: `Studentson${stamp}` } })).json();
		const cls = await (await page.request.post('/api/v1/groups', { data: { name: `Pass class ${stamp}`, kind: 'class' } })).json();
		expect((await page.request.post(`/api/v1/groups/${cls.id}/members`, { data: { personId: person.id, role: 'leader' } })).ok()).toBe(true);
		expect((await page.request.post(`/api/v1/groups/${cls.id}/members`, { data: { personId: student.id, role: 'member', joinedOn: '2026-01-04' } })).ok()).toBe(true);

		const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 400, height: 800 }, userAgent: IPHONE, isMobile: true, hasTouch: true });
		const phone = await ctx.newPage();
		await phone.goto('/pass');
		await phone.waitForLoadState('networkidle');
		await expect(phone.getByRole('heading', { name: 'Set up this phone' })).toBeVisible();
		const since = Date.now();
		await phone.getByLabel('Email').fill(email);
		await phone.getByRole('button', { name: 'Send me a link' }).click();
		await expect(phone.getByTestId('pass-sent')).toHaveText('If that email belongs to an usher or teacher here, a link is on its way. It works for 15 minutes.');

		await phone.goto(await linkFor(email, since));
		await expect(phone.getByRole('heading', { name: 'Set up this phone for Pat Passington?' })).toBeVisible();
		await phone.getByRole('button', { name: 'Use this phone' }).click();
		await phone.waitForURL(`${BASE}/pass`);
		await expect(phone.getByRole('heading', { name: 'Your pass' })).toBeVisible();
		await expect(phone.getByTestId('pass-who')).toContainText('Pat Passington');
		await expect(phone.getByRole('link', { name: 'Record a count' })).toBeVisible();
		await expect(phone.getByText('Add this page to your home screen')).toBeVisible();
		// Nothing on the page is wider than the phone.
		expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);

		// The class: tap the student, add a visitor, send the report.
		await phone.getByRole('link', { name: `Pass class ${stamp}` }).click();
		await expect(phone.getByRole('heading', { name: `Pass class ${stamp}` })).toBeVisible();
		await phone.waitForLoadState('networkidle');
		await phone.getByRole('button', { name: `Sam Studentson${stamp}` }).click();
		await expect(phone.getByRole('button', { name: `Sam Studentson${stamp}` })).toHaveAttribute('aria-pressed', 'true');
		await phone.getByRole('button', { name: 'Add a visitor' }).click();
		await phone.getByLabel('First name').fill('Vera');
		await phone.getByLabel('Last name').fill(`Visitorly${stamp}`);
		await phone.getByRole('button', { name: 'Add new visitor' }).click();
		await expect(phone.getByRole('list', { name: 'Visitors' })).toContainText(`Vera Visitorly${stamp}`);
		await phone.getByLabel('Bibles brought').fill('2');
		await phone.getByRole('button', { name: 'Send the report' }).click();
		await expect(phone.getByRole('status')).toBeVisible();
		await expect(phone.getByText('Assign a visit')).toHaveCount(0);
		expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
		await phone.screenshot({ path: 'docs/screenshots/passes/class-report-phone.png', fullPage: true });

		// The superintendent's Sunday view shows who sent it, from which phone.
		const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
		await page.goto(`/sunday-school/sunday?date=${today}`);
		await expect(page.getByRole('row').filter({ hasText: `Pass class ${stamp}` })).toContainText('Pat Passington (pass, iPhone, Safari)');
		await phone.goto('/pass');

		await page.goto('/settings/passes');
		await page.waitForLoadState('networkidle');
		const row = page.getByTestId('pass-device').filter({ hasText: 'Pat Passington' });
		await expect(row).toContainText('iPhone, Safari');
		page.once('dialog', (d) => d.accept());
		await row.getByRole('button', { name: 'Revoke' }).click();
		await expect(row).toHaveCount(0);

		await phone.reload();
		await expect(phone.getByTestId('pass-inactive')).toBeVisible();
		await expect(phone.getByRole('heading', { name: 'Set up this phone' })).toBeVisible();
		await phone.goto('/pass/count');
		await expect(phone).toHaveURL(`${BASE}/pass`);
		await ctx.close();
	} finally {
		await page.request.patch('/api/v1/settings/email', { data: { host: '', from: '' } });
		await page.request.patch(`/api/v1/services/${service.id}`, { data: { active: false } });
	}
});
