/** Phase 2, P4: faith promise commitments and progress. */
import { describe, it, expect, beforeAll } from 'vitest';
import { as } from '../helpers/session';
import { q } from '../helpers/db';
import { makeHousehold, makePerson } from '../helpers/fixtures';

let missions: string;
let tithe: string;
let unit: string;
let other: string;

beforeAll(async () => {
	const t = await as('treasurer');
	missions = (await t.post('/api/v1/funds', { name: 'Faith promise missions ' + Date.now() })).body.id;
	tithe = (await t.post('/api/v1/funds', { name: 'Faith promise tithes ' + Date.now() })).body.id;
	const h = await makeHousehold('Promise');
	await makePerson({ householdId: h.id, householdRole: 'head' });
	unit = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: 'Promise family' })).body.id;
	const h2 = await makeHousehold('Unpromised');
	other = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h2.id, name: 'Unpromised family' })).body.id;
});

const gift = (u: string, fund: string, date: string, cents: number) => q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, $3, $4, 'cash', 'import:csv')`, [u, fund, date, cents]);

describe('faith promise', () => {
	it('needs a faith promise fund first, and only one fund can be it', async () => {
		const t = await as('treasurer');
		await q(`update fund set faith_promise = false`);
		const r = await t.put(`/api/v1/giving-units/${unit}/faith-promise`, { year: 2018, amountCents: 120000 });
		expect(r.status).toBe(409);
		expect(r.body.error).toMatch(/faith promise fund/);
		expect((await t.patch(`/api/v1/funds/${tithe}`, { faithPromise: true })).status).toBe(200);
		expect((await t.patch(`/api/v1/funds/${missions}`, { faithPromise: true })).status).toBe(200);
		const flagged = await q(`select id from fund where faith_promise and deleted_at is null`);
		expect(flagged.map((f) => f.id)).toEqual([missions]);
	});

	it('counts only gifts to the faith promise fund in the commitment year', async () => {
		const t = await as('treasurer');
		expect((await t.put(`/api/v1/giving-units/${unit}/faith-promise`, { year: 2018, amountCents: 120000, notes: '$100 a month' })).status).toBe(200);
		await gift(unit, missions, '2018-01-07', 10000);
		await gift(unit, missions, '2018-06-03', 20000);
		await gift(unit, missions, '2017-12-31', 50000); // last year
		await gift(unit, missions, '2019-01-06', 50000); // next year
		await gift(unit, tithe, '2018-03-04', 70000); // another fund
		await gift(other, missions, '2018-05-06', 2500); // no promise
		// A gift still in an open offering does not count yet.
		const c = await as('counter');
		const env = 'FP' + Date.now().toString().slice(-6);
		await t.post(`/api/v1/giving-units/${unit}/envelopes`, { envelopeNumber: env, startDate: '2018-01-01' });
		const b = (await c.post('/api/v1/batches', { batchDate: '2018-07-01', label: 'Missions Sunday', expectedCashCents: 0, expectedCheckCents: 0 })).body.id;
		await c.post(`/api/v1/batches/${b}/entries`, { envelopeNumber: env, method: 'other', gifts: [{ fundId: missions, amountCents: 40000 }] });

		const p = (await t.get(`/api/v1/giving-units/${unit}/faith-promise?year=2018`)).body;
		expect(p).toMatchObject({ fundId: missions, promisedCents: 120000, givenCents: 30000, percent: 25, notes: '$100 a month' });

		const rep = (await (await as('pastor')).get('/api/v1/reports/faith-promise?year=2018')).body;
		expect(rep.fund.id).toBe(missions);
		expect(rep.rows).toEqual([expect.objectContaining({ givingUnitId: unit, promisedCents: 120000, givenCents: 30000, remainingCents: 90000, percent: 25, envelope: env })]);
		expect(rep).toMatchObject({ promisedCents: 120000, givenCents: 30000, givenWithoutPromiseCents: 2500, unitsWithoutPromise: 1 });

		// The unit page shows the bar.
		const html = await (await (await as('treasurer')).fetch(`/giving/${unit}?year=2018`)).text();
		expect(html).toContain('25% of $1,200.00 promised');
	});

	it('changes and removes a promise', async () => {
		const t = await as('treasurer');
		const r = await t.put(`/api/v1/giving-units/${unit}/faith-promise`, { year: 2018, amountCents: 60000 });
		expect(r.body.amountCents).toBe(60000);
		expect((await t.get(`/api/v1/giving-units/${unit}/faith-promise?year=2018`)).body.percent).toBe(50);
		expect((await t.put(`/api/v1/giving-units/${unit}/faith-promise`, { year: 2018, amountCents: -5 })).status).toBe(400);
		expect((await t.put(`/api/v1/giving-units/${unit}/faith-promise`, { year: 2018, amountCents: 0 })).body).toMatchObject({ removed: true });
		expect((await t.get(`/api/v1/giving-units/${unit}/faith-promise?year=2018`)).body).toMatchObject({ promisedCents: 0, percent: null });
	});

	it('keeps commitments to giving roles', async () => {
		for (const role of ['clerk', 'counter', 'deacon', 'administrator', 'visitation', 'superintendent'] as const) {
			const c = await as(role);
			expect((await c.get('/api/v1/reports/faith-promise?year=2018')).status, role).toBe(403);
			expect((await c.get(`/api/v1/giving-units/${unit}/faith-promise?year=2018`)).status, role).toBe(403);
			expect((await c.put(`/api/v1/giving-units/${unit}/faith-promise`, { year: 2018, amountCents: 100 })).status, role).toBe(403);
		}
		expect((await (await as('pastor')).put(`/api/v1/giving-units/${unit}/faith-promise`, { year: 2018, amountCents: 100 })).status).toBe(403);
		expect((await (await as('pastor')).get('/api/v1/reports/faith-promise?year=2018')).status).toBe(200);
	});
});
