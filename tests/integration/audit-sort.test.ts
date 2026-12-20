/**
 * The audit log is paged, so its table sorts on the server (sortable-tables.md): whitelisted columns only,
 * anything else falls back to newest first, and a sorted log pages by offset.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { as } from '../helpers/session';
import { systemActor } from '../../src/lib/server/actor';

afterAll(async () => {
	await (await import('../../src/lib/server/db')).closeDb();
});

describe('audit log sort', () => {
	it('orders by a whitelisted column, either way, and pages by offset', async () => {
		const { listAudit } = await import('../../src/lib/server/audit');
		const a = systemActor(['audit.view']);
		const what = (rows: { action: string }[]) => rows.map((r) => r.action);
		const asc = await listAudit(a, { sort: 'what', dir: 'asc', limit: 50 });
		expect(what(asc)).toEqual([...what(asc)].sort());
		const desc = await listAudit(a, { sort: 'what', dir: 'desc', limit: 50 });
		expect(what(desc)).toEqual([...what(desc)].sort().reverse());
		const next = await listAudit(a, { sort: 'what', dir: 'asc', limit: 50, offset: 50 });
		if (next.length) expect(next[0].action >= asc.at(-1)!.action).toBe(true);
		expect(next.map((r) => r.id).filter((id) => asc.some((x) => x.id === id))).toEqual([]);
	});

	it('ignores anything not on the list, including prototype names', async () => {
		const { listAudit } = await import('../../src/lib/server/audit');
		const a = systemActor(['audit.view']);
		const plain = (await listAudit(a, { limit: 20 })).map((r) => r.id);
		for (const sort of ['constructor', '__proto__', 'id; drop table person', 'details']) {
			expect((await listAudit(a, { sort, dir: 'asc', limit: 20 })).map((r) => r.id)).toEqual(plain);
		}
	});

	it('the Settings page takes ?sort=&dir= and still needs audit.view', async () => {
		const admin = await as('administrator');
		const r = await admin.fetch('/settings/audit?sort=who&dir=asc', { headers: { accept: 'text/html' } });
		expect(r.status).toBe(200);
		expect(await r.text()).toContain('aria-sort="ascending"');
		expect((await (await as('clerk')).fetch('/settings/audit?sort=who', { headers: { accept: 'text/html' } })).status).toBe(403);
	});
});
