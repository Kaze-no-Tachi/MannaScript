/** Tags: one tag per name regardless of case, filters with all or any, #tag search, bulk, rename and merge, permissions. */
import { describe, it, expect } from 'vitest';
import { as } from '../helpers/session';
import { auditSince, maxAuditId, q } from '../helpers/db';
import { fake, makeHousehold, makePerson } from '../helpers/fixtures';

const unique = fake('t').toLowerCase();

describe('tags', () => {
	it('reuses a tag whatever the case and spacing, and writes one audit row per change', async () => {
		const c = await as('clerk');
		const p = await makePerson();
		const mark = await maxAuditId();
		const a = await c.post(`/api/v1/people/${p.id}/tags`, { name: `Piano ${unique}` });
		expect(a.status, JSON.stringify(a.body)).toBe(201);
		const b = await c.post(`/api/v1/people/${p.id}/tags`, { name: `  PIANO   ${unique.toUpperCase()} ` });
		expect(b.body).toMatchObject({ added: false, tag: { id: a.body.tag.id, name: `Piano ${unique}` } });
		expect(await auditSince(mark)).toHaveLength(1);
		expect((await c.del(`/api/v1/people/${p.id}/tags/${a.body.tag.id}`)).status).toBe(200);
		const rows = await auditSince(mark);
		expect(rows.map((r) => [r.action, r.entity])).toEqual([['create', 'person_tag'], ['delete', 'person_tag']]);
	});

	it('filters lists by all or any of the tags, and by #tag in the search box', async () => {
		const c = await as('clerk');
		const both = await makePerson({ firstName: 'Both' });
		const one = await makePerson({ firstName: 'One' });
		const [t1, t2] = [`choir-${unique}`, `ride-${unique}`];
		await c.post('/api/v1/tags/bulk', { action: 'add', name: t1, personIds: [both.id, one.id] });
		await c.post('/api/v1/tags/bulk', { action: 'add', name: t2, personIds: [both.id] });
		const ids = async (qs: string) => (await c.get(`/api/v1/people?status=all&${qs}`)).body.map((r: any) => r.id).sort();
		expect(await ids(`tags=${t1},${t2}`)).toEqual([both.id]);
		expect(await ids(`tags=${t1},${t2}&tagMode=any`)).toEqual([both.id, one.id].sort());
		expect(await ids(`q=${encodeURIComponent('#' + t2)}`)).toEqual([both.id]);
		expect(await ids(`tags=no-such-tag-${unique}`)).toEqual([]);
		const row = (await c.get(`/api/v1/people?status=all&tags=${t2}`)).body[0];
		expect(row.tags.map((t: any) => t.name).sort()).toEqual([t1, t2].sort());
		// Households too.
		const h = await makeHousehold('Tagged');
		await c.post(`/api/v1/households/${h.id}/tags`, { name: t1 });
		const html = await (await c.fetch(`/households?tags=${t1}`, { headers: { accept: 'text/html' } })).text();
		expect(html).toContain(h.id);
	});

	it('bulk removes, and only people.edit may change tags', async () => {
		const c = await as('clerk');
		const p = await makePerson();
		const t = `bulk-${unique}`;
		expect((await c.post('/api/v1/tags/bulk', { action: 'add', name: t, personIds: [p.id] })).body.changed).toBe(1);
		expect((await c.post('/api/v1/tags/bulk', { action: 'remove', name: t.toUpperCase(), personIds: [p.id] })).body.changed).toBe(1);
		for (const role of ['deacon', 'treasurer', 'teacher', 'counter'] as const) {
			const r = await as(role);
			expect((await r.post(`/api/v1/people/${p.id}/tags`, { name: t })).status, role).toBe(403);
			expect((await r.post('/api/v1/tags/bulk', { action: 'add', name: t, personIds: [p.id] })).status, role).toBe(403);
		}
		expect((await (await as('deacon')).get('/api/v1/tags')).status).toBe(200);
		expect((await (await as('teacher')).get('/api/v1/tags')).status).toBe(403);
	});

	it('renames and merges tags (administrators only)', async () => {
		const c = await as('clerk');
		const p = await makePerson();
		const p2 = await makePerson();
		const bad = (await c.post(`/api/v1/people/${p.id}/tags`, { name: `shutin-${unique}` })).body.tag;
		const good = (await c.post(`/api/v1/people/${p2.id}/tags`, { name: `shut-in-${unique}` })).body.tag;
		await c.post(`/api/v1/people/${p2.id}/tags`, { name: `shutin-${unique}` });
		expect((await c.post(`/api/v1/tags/${bad.id}/merge`, { into: good.id })).status).toBe(403);
		const admin = await as('administrator');
		expect((await admin.patch(`/api/v1/tags/${bad.id}`, { name: `SHUT-IN-${unique}` })).status).toBe(409);
		const m = await admin.post(`/api/v1/tags/${bad.id}/merge`, { into: good.id });
		expect(m.status, JSON.stringify(m.body)).toBe(200);
		expect(m.body).toMatchObject({ people: 2 });
		const left = await q(`select person_id from person_tag where tag_id = $1 order by person_id`, [good.id]);
		expect(left.map((r) => r.person_id).sort()).toEqual([p.id, p2.id].sort());
		expect(await q(`select 1 from tag where id = $1`, [bad.id])).toHaveLength(0);
		const r = await admin.patch(`/api/v1/tags/${good.id}`, { name: `Shut-in ${unique}` });
		expect(r.body.name).toBe(`Shut-in ${unique}`);
	});
});
