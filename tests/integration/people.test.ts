import { describe, it, expect } from 'vitest';
import { as, anon, userOf } from '../helpers/session';
import { q, maxAuditId, auditSince } from '../helpers/db';
import { makeHousehold, makePerson, enrollInClassTaughtBy, fake } from '../helpers/fixtures';

describe('people and households', () => {
	it('creates a person in a household and keeps the household history', async () => {
		const h = await makeHousehold();
		const p = await makePerson({ householdId: h.id, householdRole: 'head', mobilePhone: '(812) 555-0100' });
		const clerk = await as('clerk');
		const profile = await clerk.get(`/api/v1/people/${p.id}`);
		expect(profile.status).toBe(200);
		expect(profile.body.status).toBe('attender');
		expect(profile.body.household.id).toBe(h.id);
		expect(profile.body.history).toHaveLength(1);
	});

	it('finds people by name, household and phone digits', async () => {
		const h = await makeHousehold('Findme');
		const p = await makePerson({ householdId: h.id, mobilePhone: '(812) 555-0177' });
		const clerk = await as('clerk');
		for (const term of [p.lastName, 'Findme', '555-0177', '5550177']) {
			const r = await clerk.get('/api/v1/people?q=' + encodeURIComponent(term));
			expect(r.body.map((x: any) => x.id), term).toContain(p.id);
		}
	});

	it('moves a person to another household in one step and keeps where they lived', async () => {
		const a = await makeHousehold();
		const b = await makeHousehold();
		const p = await makePerson({ householdId: a.id, householdRole: 'child' });
		const clerk = await as('clerk');
		const mark = await maxAuditId();
		const r = await clerk.post(`/api/v1/people/${p.id}/move`, { householdId: b.id, householdRole: 'head', date: '2026-06-01' });
		expect(r.status).toBe(200);
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(1);
		expect(rows[0].action).toBe('move');
		expect(rows[0].before.householdId).toBe(a.id);
		expect(rows[0].after.householdId).toBe(b.id);
		const hist = await q('select household_id, start_date, end_date from household_history where person_id = $1 order by start_date', [p.id]);
		expect(hist).toHaveLength(2);
		expect(hist.find((x) => x.household_id === a.id).end_date).toBe('2026-06-01');
		expect(hist.find((x) => x.household_id === b.id).end_date).toBeNull();
	});

	it('links family across households and shows the inverse with gendered labels', async () => {
		const dad = await makePerson({ firstName: 'Abel', gender: 'male' });
		const son = await makePerson({ firstName: 'Seth', gender: 'male' });
		const clerk = await as('clerk');
		expect((await clerk.post('/api/v1/relationships', { personId: dad.id, relatedPersonId: son.id, kind: 'parent' })).status).toBe(201);
		expect((await clerk.post('/api/v1/relationships', { personId: son.id, relatedPersonId: dad.id, kind: 'child' })).status).toBe(409);
		const sonView = await clerk.get(`/api/v1/people/${son.id}`);
		expect(sonView.body.relationships[0]).toMatchObject({ personId: dad.id, label: 'Father' });
		const dadView = await clerk.get(`/api/v1/people/${dad.id}`);
		expect(dadView.body.relationships[0]).toMatchObject({ personId: son.id, label: 'Son' });
	});

	it('checks custom field values by type', async () => {
		const admin = await as('administrator');
		const f = await admin.post('/api/v1/custom-fields', { label: 'Shut-in ' + fake('x'), type: 'boolean' });
		const c = await admin.post('/api/v1/custom-fields', { label: 'Usher team ' + fake('x'), type: 'choice', choices: ['A', 'B'] });
		expect(f.status).toBe(201);
		const clerk = await as('clerk');
		expect((await clerk.post('/api/v1/custom-fields', { label: 'Nope', type: 'text' })).status).toBe(403);
		const p = await makePerson();
		expect((await clerk.patch(`/api/v1/people/${p.id}`, { custom: { [c.body.key]: 'C' } })).status).toBe(400);
		expect((await clerk.patch(`/api/v1/people/${p.id}`, { custom: { [f.body.key]: 'maybe' } })).status).toBe(400);
		const ok = await clerk.patch(`/api/v1/people/${p.id}`, { custom: { [c.body.key]: 'B', [f.body.key]: true } });
		expect(ok.status).toBe(200);
		const list = await clerk.get(`/api/v1/people?customKey=${c.body.key}&customValue=B`);
		expect(list.body.map((x: any) => x.id)).toEqual([p.id]);
	});

	it('soft-deletes people and keeps the row', async () => {
		const p = await makePerson();
		const clerk = await as('clerk');
		expect((await clerk.del(`/api/v1/people/${p.id}`)).status).toBe(200);
		expect((await clerk.get(`/api/v1/people/${p.id}`)).status).toBe(404);
		const rows = await q('select deleted_at from person where id = $1', [p.id]);
		expect(rows[0].deleted_at).not.toBeNull();
	});

	it('refuses to remove a household that still has people', async () => {
		const h = await makeHousehold();
		await makePerson({ householdId: h.id });
		expect((await (await as('clerk')).del(`/api/v1/households/${h.id}`)).status).toBe(409);
	});

	it('lets read-only roles look but not change', async () => {
		const p = await makePerson();
		const deacon = await as('deacon');
		expect((await deacon.get(`/api/v1/people/${p.id}`)).status).toBe(200);
		expect((await deacon.patch(`/api/v1/people/${p.id}`, { firstName: 'X' })).status).toBe(403);
		expect((await deacon.post('/api/v1/people', { firstName: 'X', lastName: 'Y' })).status).toBe(403);
	});

	it('shows a teacher only the people in their own class', async () => {
		const mine = await makePerson();
		const other = await makePerson();
		await enrollInClassTaughtBy(mine.id, userOf('teacher').id);
		const teacher = await as('teacher');
		const list = await teacher.get('/api/v1/people');
		expect(list.status).toBe(200);
		const ids = list.body.map((x: any) => x.id);
		expect(ids).toContain(mine.id);
		expect(ids).not.toContain(other.id);
		expect((await teacher.get(`/api/v1/people/${mine.id}`)).status).toBe(200);
		expect((await teacher.get(`/api/v1/people/${other.id}`)).status).toBe(404);
		expect((await teacher.get('/api/v1/households')).status).toBe(403);
	});

	it('refuses everything to someone signed out', async () => {
		expect((await anon().get('/api/v1/people')).status).toBe(401);
		expect((await anon().post('/api/v1/people', { firstName: 'X', lastName: 'Y' })).status).toBe(401);
	});
});
