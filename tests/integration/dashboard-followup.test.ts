import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { as, userOf } from '../helpers/session';
import { makePerson, fake, personOf } from '../helpers/fixtures';

const cardCount = (html: string, card: string) => {
	const m = new RegExp(`data-count="(\\d+)"[^>]*data-card="${card}"|data-card="${card}"[^>]*data-count="(\\d+)"`).exec(html);
	return m ? Number(m[1] ?? m[2]) : null;
};

beforeAll(async () => {
	const last = fake('Dash');
	const v = await as('visitation');
	await makePerson({ lastName: last, nonMemberStatus: 'visitor', firstVisitDate: '2026-01-04' });
	const s = await makePerson({ lastName: last, nonMemberStatus: 'visitor', firstVisitDate: '2026-11-01' });
	await v.post('/api/v1/visits', { personId: s.id, outcomes: ['saved'], assignee: `person:${await personOf('pastor')}`, nextStep: 'Baptism talk', nextStepDue: '2026-01-01' });
});

afterAll(async () => {
	await (await as('administrator')).patch('/api/v1/settings/visitation', { staleDays: 7 });
});

describe('dashboard follow-up cards', () => {
	it('show counts equal to the Visitors lists they link to', async () => {
		// The Visitation team alone lands on My visits, so the pastor stands in for someone with assignments.
		for (const role of ['pastor', 'clerk'] as const) {
			const c = await as(role);
			const html = await (await c.fetch('/', { headers: { accept: 'text/html' } })).text();
			const stale = (await c.get('/api/v1/visitors?filter=stale')).body.length;
			const saved = (await c.get('/api/v1/visitors?filter=saved')).body.length;
			expect(cardCount(html, 'stale'), role).toBe(stale);
			expect(cardCount(html, 'saved'), role).toBe(saved);
			expect(saved).toBeGreaterThan(0);
			const mine = cardCount(html, 'mine');
			if (role === 'clerk') expect(mine).toBe((await c.get('/api/v1/visitors?filter=mine')).body.length);
			else {
				expect(mine).toBe((await c.get('/api/v1/visitors?filter=mine')).body.length);
				expect(mine).toBeGreaterThan(0);
			}
		}
		// Roles without visitation.log do not get "My follow-ups".
		const deacon = await (await (await as('deacon')).fetch('/', { headers: { accept: 'text/html' } })).text();
		expect(cardCount(deacon, 'mine')).toBeNull();
		expect(cardCount(deacon, 'stale')).not.toBeNull();
	});

	it('uses the church setting for the number of days', async () => {
		const admin = await as('administrator');
		expect((await (await as('clerk')).patch('/api/v1/settings/visitation', { staleDays: 3 })).status).toBe(403);
		expect((await admin.patch('/api/v1/settings/visitation', { staleDays: 0 })).status).toBe(400);
		await admin.patch('/api/v1/settings/visitation', { staleDays: 90 });
		const summary90 = (await (await as('clerk')).get('/api/v1/dashboard/follow-up')).body;
		await admin.patch('/api/v1/settings/visitation', { staleDays: 1 });
		const summary1 = (await (await as('clerk')).get('/api/v1/dashboard/follow-up')).body;
		expect(summary90.staleDays).toBe(90);
		expect(summary1.staleDays).toBe(1);
		expect(summary1.stale).toBeGreaterThanOrEqual(summary90.stale);
	});
});
