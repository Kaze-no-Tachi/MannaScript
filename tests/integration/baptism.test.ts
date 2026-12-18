import { describe, it, expect } from 'vitest';
import { as } from '../helpers/session';
import { addEvent, makePerson } from '../helpers/fixtures';

async function chip(personId: string, lastName: string) {
	const r = await (await as('clerk')).get('/api/v1/people?q=' + encodeURIComponent(lastName));
	return r.body.find((x: any) => x.id === personId).baptized;
}
async function needsList() {
	return (await (await as('clerk')).get('/api/v1/reports/needs-baptism')).body.map((x: any) => x.id);
}
async function filtered(lastName: string) {
	return (await (await as('clerk')).get(`/api/v1/people?needsBaptism=true&q=${encodeURIComponent(lastName)}`)).body.map((x: any) => x.id);
}
async function baptize(personId: string, body: Record<string, unknown>) {
	const r = await (await as('clerk')).post(`/api/v1/people/${personId}/spiritual-records`, { type: 'baptism', eventDate: '2010-05-02', ...body });
	expect(r.status, JSON.stringify(r.body)).toBe(201);
	return r.body;
}

describe('baptized elsewhere flags only what needs attention', () => {
	it('baptized here: Yes, not on the list', async () => {
		const p = await makePerson();
		await addEvent(p.id, 'received_experience_baptism', '2010-05-02');
		await baptize(p.id, {});
		expect(await chip(p.id, p.lastName)).toBe('yes');
		expect(await needsList()).not.toContain(p.id);
		expect(await filtered(p.lastName)).not.toContain(p.id);
	});

	it('received by letter with a baptism elsewhere: accepted by default, Yes (elsewhere), not on the list', async () => {
		const p = await makePerson();
		await addEvent(p.id, 'received_letter', '2012-01-08', { church: 'Fictional Baptist Church' });
		const b = await baptize(p.id, { elsewhere: true, place: 'Fictional Baptist Church' });
		expect(b.accepted).toBe(true);
		expect(await chip(p.id, p.lastName)).toBe('yes_elsewhere');
		expect(await needsList()).not.toContain(p.id);

		// The pastor decides it needs baptism here after all.
		await (await as('clerk')).patch(`/api/v1/spiritual-records/${b.id}`, { accepted: false });
		expect(await chip(p.id, p.lastName)).toBe('needs');
		expect(await needsList()).toContain(p.id);
		expect(await filtered(p.lastName)).toContain(p.id);
	});

	it('received by statement with a baptism elsewhere: needs baptism unless accepted', async () => {
		const p = await makePerson();
		await addEvent(p.id, 'received_statement', '2013-03-03');
		const b = await baptize(p.id, { elsewhere: true });
		expect(b.accepted).toBe(false);
		expect(await chip(p.id, p.lastName)).toBe('needs');
		expect(await needsList()).toContain(p.id);
		await (await as('clerk')).patch(`/api/v1/spiritual-records/${b.id}`, { accepted: true });
		expect(await chip(p.id, p.lastName)).toBe('yes_elsewhere');
		expect(await needsList()).not.toContain(p.id);
	});

	it('a member with no baptism, and anyone saved, needs baptism; a visitor with no records is unknown', async () => {
		const member = await makePerson();
		await addEvent(member.id, 'received_statement', '2014-04-06');
		expect(await chip(member.id, member.lastName)).toBe('needs');
		const saved = await makePerson({ nonMemberStatus: 'visitor' });
		await (await as('clerk')).post(`/api/v1/people/${saved.id}/spiritual-records`, { type: 'salvation', eventDate: '2026-10-18' });
		expect(await chip(saved.id, saved.lastName)).toBe('needs');
		const visitor = await makePerson({ nonMemberStatus: 'visitor' });
		expect(await chip(visitor.id, visitor.lastName)).toBe('unknown');
		const list = await needsList();
		expect(list).toContain(member.id);
		expect(list).toContain(saved.id);
		expect(list).not.toContain(visitor.id);
	});
});
