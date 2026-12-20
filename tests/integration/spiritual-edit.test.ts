/**
 * Edit and delete salvation and baptism records (spiritual.edit only), with audit rows, and the link
 * from a Saved visit cleared when its salvation record is deleted.
 */
import { describe, it, expect } from 'vitest';
import { as, ROLES } from '../helpers/session';
import { makePerson } from '../helpers/fixtures';
import { auditSince, maxAuditId, one } from '../helpers/db';
import { builtinPermissions } from '../../src/lib/permissions';

const editors = ROLES.filter((r) => builtinPermissions(r).includes('spiritual.edit'));

async function record(personId: string, body: Record<string, unknown>) {
	const r = await (await as('clerk')).post(`/api/v1/people/${personId}/spiritual-records`, body);
	expect(r.status, JSON.stringify(r.body)).toBe(201);
	return r.body as { id: string };
}

describe('editing a spiritual record', () => {
	it('changes the date, place, by whom and notes, with one audit row', async () => {
		const p = await makePerson();
		const s = await record(p.id, { type: 'salvation', eventDate: '1990-05-05', place: 'Home', byWhom: 'Bro. Sample' });
		const mark = await maxAuditId();
		const r = await (await as('clerk')).patch(`/api/v1/spiritual-records/${s.id}`, { eventDate: '1990-06-01', place: 'Sunday evening service', byWhom: 'Pastor Example', notes: 'Corrected date' });
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		expect(r.body).toMatchObject({ eventDate: '1990-06-01', place: 'Sunday evening service', byWhom: 'Pastor Example', notes: 'Corrected date' });
		const rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity}`)).toEqual(['update spiritual_record']);
		expect(rows[0].before.eventDate).toBe('1990-05-05');
	});

	it('is refused for every role without spiritual.edit', async () => {
		const p = await makePerson();
		const s = await record(p.id, { type: 'baptism', eventDate: '2000-03-03' });
		for (const role of ROLES) {
			const r = await (await as(role)).patch(`/api/v1/spiritual-records/${s.id}`, { notes: 'x' });
			if (editors.includes(role)) expect(r.status, role).toBe(200);
			else expect(r.status, role).toBe(403);
		}
	});
});

describe('deleting a spiritual record', () => {
	it('names the record and keeps the full record in the audit row', async () => {
		const p = await makePerson({ firstName: 'Caleb' });
		const b = await record(p.id, { type: 'baptism', eventDate: '1985-03-03', byWhom: 'Pastor Example', notes: 'Sunday morning' });
		const info = await (await as('clerk')).get(`/api/v1/spiritual-records/${b.id}`);
		expect(info.status).toBe(200);
		expect(info.body.personName).toBe(`Caleb ${p.lastName}`);
		expect(info.body.links).toEqual({ visits: [], receivedEntries: [] });

		const mark = await maxAuditId();
		expect((await (await as('clerk')).del(`/api/v1/spiritual-records/${b.id}`)).status).toBe(200);
		const rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity}`)).toEqual(['delete spiritual_record']);
		expect(rows[0].before).toMatchObject({ id: b.id, type: 'baptism', eventDate: '1985-03-03', byWhom: 'Pastor Example', notes: 'Sunday morning' });
		expect((await (await as('clerk')).get(`/api/v1/spiritual-records/${b.id}`)).status).toBe(404);
		expect((await (await as('clerk')).get(`/api/v1/people/${p.id}/spiritual-records`)).body).toEqual([]);
	});

	it('is refused for every role without spiritual.edit', async () => {
		const p = await makePerson();
		for (const role of ROLES) {
			const s = await record(p.id, { type: 'baptism', eventDate: '2001-01-01', elsewhere: true, place: 'Fictional Baptist Church' });
			const r = await (await as(role)).del(`/api/v1/spiritual-records/${s.id}`);
			if (editors.includes(role)) expect(r.status, role).toBe(200);
			else expect(r.status, role).toBe(403);
		}
	});

	it('a salvation from a Saved visit: the confirmation names the visit, the visit stays and loses the link', async () => {
		const p = await makePerson({ nonMemberStatus: 'visitor' });
		const made = await (await as('visitation')).post('/api/v1/visits', { personId: p.id, visitDate: '2026-12-15', outcomes: ['saved'], ledBy: 'Bro. Example' });
		expect(made.status, JSON.stringify(made.body)).toBe(201);
		const sid = made.body.salvation.id as string;
		const info = await (await as('clerk')).get(`/api/v1/spiritual-records/${sid}`);
		expect(info.body.links.visits).toEqual([{ id: made.body.visit.id, visitDate: '2026-12-15' }]);

		const mark = await maxAuditId();
		const r = await (await as('clerk')).del(`/api/v1/spiritual-records/${sid}`);
		expect(r.body).toEqual({ ok: true, visitsUnlinked: 1 });
		const visit = await one('select salvation_record_id, outcomes, deleted_at from visit where id = $1', [made.body.visit.id]);
		expect(visit).toEqual({ salvation_record_id: null, outcomes: ['saved'], deleted_at: null });
		const rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity}`)).toEqual(['update visit', 'delete spiritual_record']);
		expect(rows[0].before.salvationRecordId).toBe(sid);
		expect(rows[0].after.salvationRecordId).toBeNull();
	});

	it('a baptism with a received by experience and baptism entry: the entry is named and stays', async () => {
		const p = await makePerson();
		const r = await (await as('clerk')).post(`/api/v1/people/${p.id}/events`, { kind: 'received_experience_baptism', eventDate: '2015-04-05' });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		const bid = r.body.baptism.id as string;
		const info = await (await as('clerk')).get(`/api/v1/spiritual-records/${bid}`);
		expect(info.body.links.receivedEntries).toEqual([{ id: r.body.event.id, eventDate: '2015-04-05' }]);
		expect((await (await as('clerk')).del(`/api/v1/spiritual-records/${bid}`)).status).toBe(200);
		expect(await one('select deleted_at from membership_event where id = $1', [r.body.event.id])).toEqual({ deleted_at: null });
	});
});
