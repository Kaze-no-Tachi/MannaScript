/** Menu badges: the right counts for people who can act on them, the same numbers as the dashboard. */
import { describe, it, expect } from 'vitest';
import { as } from '../helpers/session';
import { q } from '../helpers/db';
import { addEvent, makePerson } from '../helpers/fixtures';

const badges = (html: string) => {
	const out: Record<string, string> = {};
	for (const m of html.matchAll(/<span class="nl[^"]*">([^<]+)<\/span>\s*(?:<!--[^>]*-->)?\s*<span class="badge[^"]*"><span aria-hidden="true">([^<]+)<\/span>/g)) out[m[1]] = m[2];
	return out;
};

describe('menu badges', () => {
	it('show the stale visitor count, the same number as the dashboard card', async () => {
		await makePerson({ nonMemberStatus: 'visitor', firstVisitDate: '2026-01-04' });
		const c = await as('pastor', true);
		// Counts are cached for 60 seconds per user; any change the user saves clears theirs.
		await c.patch('/api/v1/me/preferences', { largeType: false });
		const html = await (await c.fetch('/', { headers: { accept: 'text/html' } })).text();
		const card = html.match(/data-count="(\d+)" data-card="stale"/)![1];
		expect(Number(card)).toBeGreaterThan(0);
		expect(badges(html)['Visitors']).toBe(card);
		expect(html).toMatch(/need a visit/);
	});

	it('show needs-baptism to spiritual.view only, and nothing to roles that cannot act', async () => {
		const m = await makePerson();
		await addEvent(m.id, 'received_statement', '2020-02-02'); // a member with no baptism on file
		const clerk = await (await (await as('clerk', true)).fetch('/', { headers: { accept: 'text/html' } })).text();
		const card = clerk.match(/Needs baptism here<\/div><div class="v">(\d+)/)?.[1];
		expect(Number(badges(clerk)['Spiritual records'] ?? 0)).toBeGreaterThan(0);
		if (card) expect(badges(clerk)['Spiritual records']).toBe(card);
		const treasurer = await (await (await as('treasurer', true)).fetch('/', { headers: { accept: 'text/html' } })).text();
		expect(badges(treasurer)['Spiritual records']).toBeUndefined();
		const teacher = await (await (await as('teacher', true)).fetch('/', { headers: { accept: 'text/html' } })).text();
		expect(Object.keys(badges(teacher))).toEqual([]);
	});

	it('count open offerings older than two days, and update at once after the user saves', async () => {
		const t = await as('treasurer', true);
		const before = Number(badges(await (await t.fetch('/', { headers: { accept: 'text/html' } })).text())['Offerings'] ?? 0);
		const b = (await t.post('/api/v1/batches', { batchDate: '2025-01-05', label: 'Old open offering', expectedCashCents: 0, expectedCheckCents: 0 })).body.id;
		const after = Number(badges(await (await t.fetch('/', { headers: { accept: 'text/html' } })).text())['Offerings'] ?? 0);
		expect(after).toBe(before + 1);
		await t.del(`/api/v1/batches/${b}`);
		expect(Number(badges(await (await t.fetch('/', { headers: { accept: 'text/html' } })).text())['Offerings'] ?? 0)).toBe(before);
	});

	it('count users who must set up two-factor, for administrators', async () => {
		const [{ n }] = await q(`select count(*)::int as n from "user" where active and two_factor_required and not coalesce(two_factor_enabled, false)`);
		const admin = await (await (await as('administrator', true)).fetch('/', { headers: { accept: 'text/html' } })).text();
		if (n > 0) expect(Number(badges(admin)['Users'])).toBeGreaterThanOrEqual(n);
		const clerk = await (await (await as('clerk', true)).fetch('/', { headers: { accept: 'text/html' } })).text();
		expect(badges(clerk)['Users']).toBeUndefined();
	});
});
