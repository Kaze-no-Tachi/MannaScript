import { describe, it, expect, beforeAll } from 'vitest';
import { as, userOf } from '../helpers/session';
import { makePerson, fake, personOf } from '../helpers/fixtures';

const last = fake('Follow');
const ids: Record<string, string> = {};

async function list(params: Record<string, string>, role: 'clerk' | 'visitation' = 'clerk') {
	const r = await (await as(role)).get('/api/v1/visitors?' + new URLSearchParams({ q: last, ...params }));
	expect(r.status).toBe(200);
	return r.body.map((x: any) => x.id) as string[];
}

beforeAll(async () => {
	const v = await as('visitation');
	ids.never = (await makePerson({ lastName: last, firstName: 'Never', nonMemberStatus: 'visitor', firstVisitDate: '2026-12-01' })).id;
	ids.olderNever = (await makePerson({ lastName: last, firstName: 'Oldnever', nonMemberStatus: 'visitor', firstVisitDate: '2026-06-07' })).id;
	ids.fresh = (await makePerson({ lastName: last, firstName: 'Fresh', nonMemberStatus: 'visitor', firstVisitDate: '2026-11-01' })).id;
	await v.post('/api/v1/visits', { personId: ids.fresh, outcomes: ['visited'], nextStep: 'Call', nextStepDue: '2099-01-01' });
	ids.late = (await makePerson({ lastName: last, firstName: 'Late', nonMemberStatus: 'visitor', firstVisitDate: '2026-10-04' })).id;
	await v.post('/api/v1/visits', { personId: ids.late, visitDate: '2026-10-11', outcomes: ['not_home'], nextStep: 'Try again', nextStepDue: '2026-10-18' });
	ids.saved = (await makePerson({ lastName: last, firstName: 'Saved', nonMemberStatus: 'attender', firstVisitDate: '2026-09-06' })).id;
	await v.post('/api/v1/visits', { personId: ids.saved, outcomes: ['gospel_presented', 'saved'] });
	ids.mine = (await makePerson({ lastName: last, firstName: 'Mine', nonMemberStatus: 'prospect', firstVisitDate: '2026-08-02' })).id;
	await v.post('/api/v1/visits', { personId: ids.mine, outcomes: ['phone_call'], source: 'phone_call', assignee: `person:${await personOf('visitation')}`, nextStep: 'Invite to revival', nextStepDue: '2099-01-01' });
	const member = await makePerson({ lastName: last, firstName: 'Member' });
	await (await as('clerk')).post(`/api/v1/people/${member.id}/membership-events`, { type: 'received_statement', eventDate: '2010-01-03' });
	ids.member = member.id;
});

describe('the Visitors page order and filters', () => {
	it('puts those needing follow-up first, then the newest first visit', async () => {
		const order = await list({});
		expect(order).not.toContain(ids.member);
		// Needs follow-up: never contacted (Never, Oldnever) and overdue (Late), by first visit, newest first.
		expect(order.slice(0, 3)).toEqual([ids.never, ids.late, ids.olderNever]);
		expect(order.slice(3)).toEqual([ids.fresh, ids.saved, ids.mine]);
	});

	it('filters: not contacted, overdue, saved but not baptized, assigned to me, source', async () => {
		expect((await list({ filter: 'not_contacted' })).sort()).toEqual([ids.never, ids.olderNever].sort());
		expect(await list({ filter: 'overdue' })).toEqual([ids.late]);
		expect(await list({ filter: 'saved' })).toEqual([ids.saved]);
		expect(await list({ filter: 'mine' }, 'visitation')).toEqual([ids.mine]);
		expect(await list({ source: 'phone_call' })).toEqual([ids.mine]);
	});

	it('finds visitors with no contact in the chosen number of days', async () => {
		const stale = await list({ filter: 'stale', days: '7' });
		// Visitors and prospects only, measured from the last contact or the first visit.
		expect(stale).toContain(ids.never);
		expect(stale).toContain(ids.olderNever);
		expect(stale).toContain(ids.late);
		expect(stale).not.toContain(ids.fresh);
		expect(stale).not.toContain(ids.saved);
	});

	it('lets only visitation.log assign follow-ups', async () => {
		expect((await (await as('deacon')).patch(`/api/v1/people/${ids.never}/follow-up`, { nextStep: 'x' })).status).toBe(403);
		const r = await (await as('visitation')).patch(`/api/v1/people/${ids.never}/follow-up`, { assignee: `person:${await personOf('visitation')}`, nextStep: 'Visit Tuesday night', nextStepDue: '2099-02-02' });
		expect(r.status).toBe(200);
		expect(await list({ filter: 'mine' }, 'visitation')).toContain(ids.never);
	});
});
