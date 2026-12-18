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
			['administrator', '/admin/roles'],
			['administrator', '/admin/users'],
			['counter', '/'],
			['counter', '/giving/offerings']
		];
		if (unit) pages.push(['treasurer', `/giving/${unit.id}`]);
		for (const [role, path] of pages) {
			const html = await (await (await as(role)).fetch(path, { headers: { accept: 'text/html' } })).text();
			expect(html, `${role} ${path}`).not.toMatch(/phase \d|coming soon/i);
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
