import { describe, it, expect } from 'vitest';
import { as } from '../helpers/session';
import { one, q } from '../helpers/db';

describe('no stale "phase" or "coming soon" wording', () => {
	it('is not shown on any main page', async () => {
		const [unit] = await q(`select id from giving_unit where deleted_at is null limit 1`);
		const pages: [Parameters<typeof as>[0], string][] = [
			['treasurer', '/'],
			['treasurer', '/giving'],
			['treasurer', '/giving/offerings'],
			['treasurer', '/giving/funds'],
			['clerk', '/members'],
			['clerk', '/members/new'],
			['administrator', '/settings/roles'],
			['administrator', '/settings/users'],
			['counter', '/'],
			['counter', '/giving/offerings']
		];
		if (unit) pages.push(['treasurer', `/giving/${unit.id}`]);
		for (const [role, path] of pages) {
			const html = await (await (await as(role)).fetch(path, { headers: { accept: 'text/html' } })).text();
			// Planned features in the menu are marked "Soon" on purpose (coming-soon.md); the pages themselves must not be.
			expect(html.replace(/<nav[\s\S]*?<\/nav>/g, ''), `${role} ${path}`).not.toMatch(/phase \d|coming soon/i);
		}
		void one;
	});

	it('hides the year-end statement button until statements exist', async () => {
		const [unit] = await q(`select id from giving_unit where deleted_at is null limit 1`);
		if (!unit) return;
		const html = await (await (await as('treasurer')).fetch(`/giving/${unit.id}`, { headers: { accept: 'text/html' } })).text();
		expect(html).not.toMatch(/Year-end statement/);
	});
});

describe('empty values are left blank', () => {
	it('shows no dash or None for a missing phone, email or check number', async () => {
		const { makePerson, makeHousehold, fake } = await import('../helpers/fixtures');
		const h = await makeHousehold('Blank');
		const p = await makePerson({ householdId: h.id, householdRole: 'head' });
		const clerk = await as('clerk');
		const profile = await (await clerk.fetch(`/members/${p.id}`, { headers: { accept: 'text/html' } })).text();
		expect(profile).not.toMatch(/<(td|div)[^>]*>(<!--[^>]*-->)*—(<!--[^>]*-->)*<\/(td|div)>/);
		const list = await (await clerk.fetch(`/members?q=${p.lastName}`, { headers: { accept: 'text/html' } })).text();
		expect(list).not.toMatch(/<td[^>]*>(<!--[^>]*-->)*None|<span class="muted[^"]*">None<\/span>/);
		const t = await as('treasurer');
		const unit = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: 'Blank family' })).body;
		const fund = (await t.post('/api/v1/funds', { name: 'Blank fund ' + fake('b') })).body.id;
		await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, '2026-05-03', 1000, 'cash', 'import:csv')`, [unit.id, fund]);
		const unitPage = await (await t.fetch(`/giving/${unit.id}?year=2026`, { headers: { accept: 'text/html' } })).text();
		expect(unitPage).not.toMatch(/<td[^>]*>(<!--[^>]*-->)*None|<span class="muted[^"]*">None<\/span>/);
		expect(unitPage).not.toMatch(/<(td|div)[^>]*>(<!--[^>]*-->)*—(<!--[^>]*-->)*<\/(td|div)>/);
	});
});
