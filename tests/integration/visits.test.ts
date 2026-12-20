import { describe, it, expect, beforeAll } from 'vitest';
import { as, userOf } from '../helpers/session';
import { maxAuditId, auditSince, one, q } from '../helpers/db';
import { makePerson, makeHousehold, personOf } from '../helpers/fixtures';

beforeAll(async () => {
	for (const r of ['clerk', 'visitation', 'deacon', 'treasurer', 'counter', 'teacher'] as const) await as(r);
});

async function salvations(personId: string) {
	return q(`select event_date, place, by_whom from spiritual_record where person_id = $1 and type = 'salvation' and deleted_at is null`, [personId]);
}

describe('visits', () => {
	it('a Saved visit writes exactly one salvation record with the visit date and the soul winner', async () => {
		const p = await makePerson({ nonMemberStatus: 'visitor' });
		const v = await as('visitation');
		const mark = await maxAuditId();
		const r = await v.post('/api/v1/visits', { personId: p.id, visitDate: '2026-12-15', outcomes: ['gospel_presented', 'saved'], workers: [{ userId: userOf('visitation').id }, { name: 'Bro. Example' }], ledBy: 'Bro. Example', note: 'Prayed at the kitchen table.' });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		expect(await salvations(p.id)).toEqual([{ event_date: '2026-12-15', place: 'Visitation', by_whom: 'Bro. Example' }]);
		expect(r.body.visit.salvationRecordId).toBe(r.body.salvation.id);
		expect((await auditSince(mark)).map((x) => `${x.action} ${x.entity}`)).toEqual(['create spiritual_record', 'create visit']);

		// Saved again: no second record; it is a profession of assurance.
		const again = await v.post('/api/v1/visits', { personId: p.id, visitDate: '2026-12-20', outcomes: ['saved'], assurance: true });
		expect(again.status).toBe(201);
		expect(again.body.salvation).toBeNull();
		expect(again.body.visit.assurance).toBe(true);
		expect(await salvations(p.id)).toHaveLength(1);
	});

	it('defaults who went to the person recording, and the soul winner to the first who went', async () => {
		const p = await makePerson({ nonMemberStatus: 'visitor' });
		const r = await (await as('clerk')).post('/api/v1/visits', { personId: p.id, outcomes: ['saved'] });
		expect(r.body.visit.workers).toEqual([{ userId: userOf('clerk').id, personId: (await one('select person_id from "user" where id = $1', [userOf('clerk').id])).person_id, name: 'Test Clerk' }]);
		expect((await salvations(p.id))[0].by_whom).toBe('Test Clerk');
	});

	it('is read by anyone who can see the person and written only with visitation.log, one audit row each', async () => {
		const p = await makePerson({ nonMemberStatus: 'visitor' });
		for (const role of ['deacon', 'treasurer'] as const) {
			expect((await (await as(role)).post('/api/v1/visits', { personId: p.id, outcomes: ['visited'] })).status, role).toBe(403);
		}
		const mark = await maxAuditId();
		const made = await (await as('visitation')).post('/api/v1/visits', { personId: p.id, outcomes: ['not_home', 'left_card'], nextStep: 'Call Thursday', nextStepDue: '2026-12-24', assignee: `person:${await personOf('visitation')}` });
		expect(made.status).toBe(201);
		expect((await auditSince(mark)).map((x) => x.entity)).toEqual(['visit']);
		for (const role of ['deacon', 'treasurer', 'clerk', 'visitation'] as const) {
			const r = await (await as(role)).get(`/api/v1/people/${p.id}/visits`);
			expect(r.status, role).toBe(200);
			expect(r.body[0].outcomes).toEqual(['not_home', 'left_card']);
		}
		expect((await (await as('counter')).get(`/api/v1/people/${p.id}/visits`)).status).toBe(403);
		expect((await (await as('teacher')).get(`/api/v1/people/${p.id}/visits`)).status).toBe(404);
		// The visit set the person's follow-up.
		const person = await (await as('clerk')).get(`/api/v1/people/${p.id}`);
		expect(person.body.person).toMatchObject({ followUpStep: 'Call Thursday', followUpDue: '2026-12-24', followUpPersonId: await personOf('visitation') });

		const upd = await (await as('visitation')).patch(`/api/v1/visits/${made.body.visit.id}`, { note: 'Neighbor says they work nights.' });
		expect(upd.status).toBe(200);
		expect((await (await as('visitation')).patch(`/api/v1/visits/${made.body.visit.id}`, { outcomes: ['saved'] })).status).toBe(400);
	});

	it('records a household visit and sets the follow-up for its heads', async () => {
		const h = await makeHousehold('Visited');
		const head = await makePerson({ householdId: h.id, householdRole: 'head', nonMemberStatus: 'visitor' });
		const kid = await makePerson({ householdId: h.id, householdRole: 'child', nonMemberStatus: 'visitor' });
		const r = await (await as('visitation')).post('/api/v1/visits', { householdId: h.id, outcomes: ['visited', 'invited'], nextStep: 'Bus pickup Sunday' });
		expect(r.status).toBe(201);
		expect((await (await as('clerk')).get(`/api/v1/people/${kid.id}/visits`)).body[0].householdVisit).toBe(true);
		expect((await (await as('clerk')).get(`/api/v1/people/${head.id}`)).body.person.followUpStep).toBe('Bus pickup Sunday');
		expect((await (await as('visitation')).post('/api/v1/visits', { householdId: h.id, outcomes: ['saved'] })).status).toBe(400);
	});

	it('lets the visitation team record visits but not edit the church book or other spiritual records', async () => {
		const p = await makePerson({ nonMemberStatus: 'visitor' });
		const v = await as('visitation');
		expect((await v.post(`/api/v1/people/${p.id}/membership-events`, { type: 'received_statement', eventDate: '2026-12-13' })).status).toBe(403);
		expect((await v.post(`/api/v1/people/${p.id}/spiritual-records`, { type: 'baptism', eventDate: '2026-12-13' })).status).toBe(403);
		expect((await v.get('/api/v1/giving-units')).status).toBe(403);
		expect((await v.get(`/api/v1/people/${p.id}/pastoral-notes`)).status).toBe(403);
		expect((await v.get(`/api/v1/people/${p.id}`)).status).toBe(200);
	});
});

describe('joining after a visit', () => {
	it('joins by experience and baptism using a baptism already recorded here, and keeps the visits', async () => {
		const p = await makePerson({ nonMemberStatus: 'visitor' });
		await (await as('visitation')).post('/api/v1/visits', { personId: p.id, outcomes: ['saved'] });
		const clerk = await as('clerk');
		expect((await clerk.post(`/api/v1/people/${p.id}/spiritual-records`, { type: 'baptism', eventDate: '2026-12-13', byWhom: 'Bro. Example Pastor' })).status).toBe(201);
		const j = await clerk.post(`/api/v1/people/${p.id}/join`, { joining: 'received_experience_baptism', receivedDate: '2026-12-13' });
		expect(j.status, JSON.stringify(j.body)).toBe(201);
		const baptisms = await q(`select event_date from spiritual_record where person_id = $1 and type = 'baptism' and deleted_at is null`, [p.id]);
		expect(baptisms).toEqual([{ event_date: '2026-12-13' }]);
		expect((await clerk.get(`/api/v1/people/${p.id}/visits`)).body).toHaveLength(1);
	});
});
