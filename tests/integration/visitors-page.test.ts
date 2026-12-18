import { describe, it, expect } from 'vitest';
import { as } from '../helpers/session';
import { addEvent, makePerson, fake } from '../helpers/fixtures';

const page = async (path: string) => (await (await as('clerk')).fetch(path, { headers: { accept: 'text/html' } })).text();

describe('Members and Visitors are separate pages over one people table', () => {
	it('never shows a visitor on Members or a member on Visitors, and joining moves the person', async () => {
		const last = fake('Split');
		const visitor = await makePerson({ lastName: last, firstName: 'Vera', nonMemberStatus: 'visitor', firstVisitDate: '2026-12-06' });
		const member = await makePerson({ lastName: last, firstName: 'Matthias' });
		await addEvent(member.id, 'received_statement', '2015-01-04');

		let members = await page(`/members?q=${last}`);
		let visitors = await page(`/visitors?q=${last}`);
		expect(members).toContain(`/members/${member.id}`);
		expect(members).not.toContain(`/members/${visitor.id}`);
		expect(visitors).toContain(`/members/${visitor.id}`);
		expect(visitors).not.toContain(`/members/${member.id}"`);

		const r = await (await as('clerk')).post(`/api/v1/people/${visitor.id}/join`, { joining: 'received_experience_baptism', receivedDate: '2026-12-13' });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		expect(r.body.baptism).toMatchObject({ eventDate: '2026-12-13', elsewhere: false });
		members = await page(`/members?q=${last}`);
		visitors = await page(`/visitors?q=${last}`);
		expect(members).toContain(`/members/${visitor.id}`);
		expect(visitors).not.toContain(`/members/${visitor.id}"`);
		// Nothing was re-entered: the same person record, first visit kept.
		const p = await (await as('clerk')).get(`/api/v1/people/${visitor.id}`);
		expect(p.body.person.firstVisitDate).toBe('2026-12-06');
		expect(p.body.status).toBe('member');
	});

	it('shows former members and the deceased one filter away on Members', async () => {
		const last = fake('Former');
		const gone = await makePerson({ lastName: last });
		await addEvent(gone.id, 'received_statement', '2000-01-02');
		await addEvent(gone.id, 'dismissed_own_request', '2010-01-03');
		expect(await page(`/members?q=${last}`)).not.toContain(`/members/${gone.id}`);
		expect(await page(`/members?q=${last}&status=former`)).toContain(`/members/${gone.id}`);
	});

	it('orders Visitors by first visit, newest first', async () => {
		const last = fake('Order');
		const older = await makePerson({ lastName: last, nonMemberStatus: 'visitor', firstVisitDate: '2026-01-04' });
		const newer = await makePerson({ lastName: last, nonMemberStatus: 'visitor', firstVisitDate: '2026-11-29' });
		const html = await page(`/visitors?q=${last}`);
		expect(html.indexOf(`/members/${newer.id}`)).toBeLessThan(html.indexOf(`/members/${older.id}`));
	});

	it('refuses to join someone already on the roll', async () => {
		const m = await makePerson();
		await addEvent(m.id, 'received_statement', '2016-02-07');
		expect((await (await as('clerk')).post(`/api/v1/people/${m.id}/join`, { joining: 'received_letter', receivedDate: '2026-12-13' })).status).toBe(422);
	});
});
