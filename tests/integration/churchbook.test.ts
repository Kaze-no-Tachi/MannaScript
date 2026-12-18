import { describe, it, expect } from 'vitest';
import { as } from '../helpers/session';
import { makePerson, addEvent } from '../helpers/fixtures';

async function onRoll(personId: string, date: string) {
	const r = await (await as('clerk')).get('/api/v1/roll?date=' + date);
	return r.body.people.some((p: any) => p.id === personId);
}

describe('church roll', () => {
	it('follows join, dismiss and restore sequences as of any date', async () => {
		const a = await makePerson();
		expect((await addEvent(a.id, 'received_letter', '2010-03-07', { church: 'Calvary Baptist Church, Sampleville', businessMeetingDate: '2010-03-03' })).status).toBe(201);
		expect((await addEvent(a.id, 'dismissed_exclusion', '2015-06-14')).status).toBe(201);
		expect((await addEvent(a.id, 'received_restored', '2018-01-07')).status).toBe(201);

		expect(await onRoll(a.id, '2010-03-06')).toBe(false);
		expect(await onRoll(a.id, '2010-03-07')).toBe(true);
		expect(await onRoll(a.id, '2015-06-13')).toBe(true);
		expect(await onRoll(a.id, '2015-06-14')).toBe(false);
		expect(await onRoll(a.id, '2017-12-31')).toBe(false);
		expect(await onRoll(a.id, '2018-01-07')).toBe(true);
		const profile = await (await as('clerk')).get(`/api/v1/people/${a.id}`);
		expect(profile.body.status).toBe('member');
	});

	it('marks a member dismissed by death as deceased and drops them from the roll', async () => {
		const b = await makePerson();
		await addEvent(b.id, 'received_experience_baptism', '2020-05-03');
		await addEvent(b.id, 'dismissed_death', '2024-02-01');
		expect(await onRoll(b.id, '2023-12-31')).toBe(true);
		expect(await onRoll(b.id, '2024-02-01')).toBe(false);
		expect((await (await as('clerk')).get(`/api/v1/people/${b.id}`)).body.status).toBe('deceased');
	});

	it('refuses events out of order', async () => {
		const c = await makePerson();
		expect((await addEvent(c.id, 'dismissed_letter', '2020-01-01')).status).toBe(422);
		expect((await addEvent(c.id, 'received_restored', '2020-01-01')).status).toBe(422);
		expect((await addEvent(c.id, 'received_statement', '2020-01-01')).status).toBe(201);
		expect((await addEvent(c.id, 'received_letter', '2021-01-01')).status).toBe(422);
		// A back-dated dismissal before they joined is refused too.
		expect((await addEvent(c.id, 'dismissed_own_request', '2019-01-01')).status).toBe(422);
		// Letters requested are notes, not roll events.
		expect((await addEvent(c.id, 'letter_requested', '2019-12-01')).status).toBe(201);
	});

	it('counts the clerk report by method', async () => {
		const year = 2003;
		const x = await makePerson();
		const y = await makePerson();
		await addEvent(x.id, 'received_experience_baptism', `${year}-04-06`);
		await addEvent(y.id, 'received_letter', `${year}-05-04`, { church: 'First Baptist Church, Exampleton' });
		await addEvent(y.id, 'dismissed_letter', `${year}-11-02`, { church: 'Grace Baptist Church, Demoville' });
		const r = await (await as('clerk')).get('/api/v1/reports/clerk?year=' + year);
		expect(r.status).toBe(200);
		expect(r.body.received.received_experience_baptism.map((e: any) => e.name)).toContain(`Testy ${x.lastName}`);
		expect(r.body.received.received_letter).toHaveLength(1);
		expect(r.body.dismissed.dismissed_letter).toHaveLength(1);
		expect(r.body.totalReceived).toBe(2);
		expect(r.body.totalDismissed).toBe(1);
		expect(r.body.netChange).toBe(1);
		expect(r.body.rollAtEnd - r.body.rollAtStart).toBe(1);
	});
});

describe('spiritual records', () => {
	it('records salvation for a non-member and flags baptism elsewhere', async () => {
		const p = await makePerson({ nonMemberStatus: 'visitor' });
		const clerk = await as('clerk');
		const s = await clerk.post(`/api/v1/people/${p.id}/spiritual-records`, { type: 'salvation', eventDate: '2026-10-18', place: 'Sunday evening service', byWhom: 'Bro. Example' });
		expect(s.status).toBe(201);
		let need = await clerk.get('/api/v1/reports/needs-baptism');
		expect(need.body.map((x: any) => x.id)).toContain(p.id);
		await clerk.post(`/api/v1/people/${p.id}/spiritual-records`, { type: 'baptism', eventDate: '2026-11-01', place: 'Calvary Baptist Church, Sampleville', elsewhere: true });
		need = await clerk.get('/api/v1/reports/needs-baptism');
		expect(need.body.find((x: any) => x.id === p.id).baptizedElsewhere).toMatch(/Calvary/);
		await clerk.post(`/api/v1/people/${p.id}/spiritual-records`, { type: 'baptism', eventDate: '2026-11-15' });
		need = await clerk.get('/api/v1/reports/needs-baptism');
		expect(need.body.map((x: any) => x.id)).not.toContain(p.id);
	});

	it('hides spiritual records from roles without that permission', async () => {
		const p = await makePerson();
		await (await as('clerk')).post(`/api/v1/people/${p.id}/spiritual-records`, { type: 'salvation', eventDate: '2001-01-01' });
		const treasurer = await as('treasurer');
		expect((await treasurer.get(`/api/v1/people/${p.id}/spiritual-records`)).status).toBe(403);
		const profile = await treasurer.get(`/api/v1/people/${p.id}`);
		expect(profile.body.spiritual).toBeNull();
		const list = await treasurer.get('/api/v1/people?q=' + p.lastName);
		expect(list.body[0].baptized).toBeUndefined();
	});
});

describe('pastoral notes', () => {
	it('are for the Pastor only, not the Administrator or Clerk', async () => {
		const p = await makePerson();
		const pastor = await as('pastor');
		expect((await pastor.post(`/api/v1/people/${p.id}/pastoral-notes`, { body: 'Visited; pray for health.' })).status).toBe(201);
		expect((await pastor.get(`/api/v1/people/${p.id}/pastoral-notes`)).body).toHaveLength(1);
		for (const role of ['administrator', 'clerk', 'deacon'] as const) {
			const c = await as(role);
			expect((await c.get(`/api/v1/people/${p.id}/pastoral-notes`)).status, role).toBe(403);
			expect((await c.post(`/api/v1/people/${p.id}/pastoral-notes`, { body: 'x' })).status, role).toBe(403);
		}
	});
});
