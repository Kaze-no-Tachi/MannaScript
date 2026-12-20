/**
 * A person is baptized or not: no rebaptism, no accepted or not-accepted baptism from another church.
 * The only list left is "Baptism not recorded": members received by experience and baptism with no
 * baptism record at all (missing data).
 */
import { describe, it, expect } from 'vitest';
import { as } from '../helpers/session';
import { addEvent, makePerson, notRecorded } from '../helpers/fixtures';
import { q } from '../helpers/db';

async function column(personId: string, lastName: string) {
	const r = await (await as('clerk')).get('/api/v1/people?q=' + encodeURIComponent(lastName));
	return r.body.find((x: any) => x.id === personId).baptized;
}
async function baptize(personId: string, body: Record<string, unknown>) {
	const r = await (await as('clerk')).post(`/api/v1/people/${personId}/spiritual-records`, { type: 'baptism', eventDate: '2010-05-02', ...body });
	expect(r.status, JSON.stringify(r.body)).toBe(201);
	return r.body;
}

describe('baptism is recorded or not', () => {
	it('baptized here: Yes', async () => {
		const p = await makePerson();
		await addEvent(p.id, 'received_experience_baptism', '2010-05-02');
		await baptize(p.id, {});
		expect(await column(p.id, p.lastName)).toBe('yes');
		expect(await notRecorded()).not.toContain(p.id);
	});

	it('baptized at another church: just a baptism with that church name, Yes (elsewhere), whatever way they were received', async () => {
		for (const type of ['received_letter', 'received_statement']) {
			const p = await makePerson();
			await addEvent(p.id, type, '2012-01-08', type === 'received_letter' ? { church: 'Fictional Baptist Church' } : {});
			const b = await baptize(p.id, { elsewhere: true, place: 'Fictional Baptist Church', accepted: false });
			expect(b).not.toHaveProperty('accepted');
			expect(b.place).toBe('Fictional Baptist Church');
			expect(await column(p.id, p.lastName)).toBe('yes_elsewhere');
			expect(await notRecorded()).not.toContain(p.id);
		}
	});

	it('no baptism record: Not recorded in the column, for members, the saved and visitors alike', async () => {
		const member = await makePerson();
		await addEvent(member.id, 'received_statement', '2015-03-01');
		expect(await column(member.id, member.lastName)).toBe('none');
		const visitor = await makePerson({ nonMemberStatus: 'visitor' });
		expect(await column(visitor.id, visitor.lastName)).toBe('none');
	});

	it('the accepted column is gone', async () => {
		expect(await q(`select 1 from information_schema.columns where table_name = 'spiritual_record' and column_name = 'accepted'`)).toEqual([]);
	});
});

describe('Baptism not recorded', () => {
	it('lists members received by experience and baptism with no baptism record, and drops them once it is recorded', async () => {
		const p = await makePerson();
		await addEvent(p.id, 'received_experience_baptism', '2019-06-02');
		expect(await notRecorded()).toContain(p.id);
		await baptize(p.id, { eventDate: '2019-06-02' });
		expect(await notRecorded()).not.toContain(p.id);
	});

	it('leaves out members received another way, and people who are not members', async () => {
		const letter = await makePerson();
		await addEvent(letter.id, 'received_letter', '2019-06-02', { church: 'Fictional Baptist Church' });
		const saved = await makePerson({ nonMemberStatus: 'visitor' });
		await (await as('clerk')).post(`/api/v1/people/${saved.id}/spiritual-records`, { type: 'salvation', eventDate: '2026-01-01' });
		const list = await notRecorded();
		expect(list).not.toContain(letter.id);
		expect(list).not.toContain(saved.id);
	});

	it('the needs-baptism report is gone', async () => {
		expect((await (await as('clerk')).get('/api/v1/reports/needs-baptism')).status).toBe(404);
	});
});
