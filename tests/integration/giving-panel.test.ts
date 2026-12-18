/** G2: the Giving panel on member and household pages. */
import { describe, it, expect, beforeAll } from 'vitest';
import { as } from '../helpers/session';
import { q } from '../helpers/db';
import { makeHousehold, makePerson } from '../helpers/fixtures';

let fund: string;
let household: { id: string };
let head: { id: string };
let teen: { id: string };
let unit: string;

beforeAll(async () => {
	const t = await as('treasurer');
	fund = (await t.post('/api/v1/funds', { name: 'Panel tithes ' + Date.now() })).body.id;
	household = await makeHousehold('Panel');
	head = await makePerson({ householdId: household.id, householdRole: 'head', firstName: 'Paneled' });
	teen = await makePerson({ householdId: household.id, householdRole: 'child', firstName: 'Teen' });
});

describe('the Giving panel', () => {
	it('offers Set up giving when there is no unit, with the next free envelope and a household or individual choice', async () => {
		const t = await as('treasurer');
		const p = (await t.get(`/api/v1/people/${head.id}/giving`)).body;
		expect(p.giving).toBeNull();
		expect(p.setup.household.id).toBe(household.id);
		expect(p.setup.household.name).toMatch(/^Paneled /);
		expect(p.setup.individual.personId).toBe(head.id);
		expect(p.setup.suggestedEnvelope).toMatch(/^\d+$/);
		const taken = await q(`select 1 from envelope_assignment where envelope_number = $1 and end_date is null`, [p.setup.suggestedEnvelope]);
		expect(taken).toHaveLength(0);
		const h = (await t.get(`/api/v1/households/${household.id}/giving`)).body;
		expect(h.setup.individual).toBeNull();

		const made = await t.post('/api/v1/giving-units', { kind: 'household', householdId: household.id, name: p.setup.household.name, envelopeNumber: p.setup.suggestedEnvelope, startDate: '2026-01-01' });
		expect(made.status, JSON.stringify(made.body)).toBe(201);
		unit = made.body.id;
	});

	it('shows the household unit for each member, with the same totals as the giving unit page', async () => {
		const t = await as('treasurer');
		const year = new Date().getFullYear();
		for (let i = 0; i < 7; i++) await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, $3, $4, 'cash', 'import:csv')`, [unit, fund, `${year}-0${(i % 3) + 1}-0${i + 1}`, 1000 * (i + 1)]);
		await t.post('/api/v1/gifts', { givingUnitId: unit, giftDate: `${year}-01-15`, checkNumber: '77', gifts: [{ fundId: fund, amountCents: 5000 }] });
		const forHead = (await t.get(`/api/v1/people/${head.id}/giving`)).body;
		const forTeen = (await t.get(`/api/v1/people/${teen.id}/giving`)).body;
		const forHouse = (await t.get(`/api/v1/households/${household.id}/giving`)).body;
		const page = (await t.get(`/api/v1/giving-units/${unit}?year=${year}`)).body;
		for (const p of [forHead, forTeen, forHouse]) {
			expect(p.giving.unit.id).toBe(unit);
			expect(p.giving.totalCents).toBe(page.totalCents);
			expect(p.giving.fundTotals).toEqual(page.fundTotals);
			expect(p.giving.recent).toHaveLength(5);
		}
		expect(forHead.via).toBe('household');
		expect(forHead.giving.recent[0].giftDate >= forHead.giving.recent[4].giftDate).toBe(true);
		expect(forHead.giving.lastGiftDate).toBe(forHead.giving.recent[0].giftDate);
		expect(forHead.giving.recent.some((r: any) => r.offering === 'Direct')).toBe(true);
		expect(forHead.can).toEqual({ edit: true, entry: true });
		expect((await (await as('pastor')).get(`/api/v1/people/${head.id}/giving`)).body.can).toEqual({ edit: false, entry: false });
	});

	it('shows a person their own unit when they give individually', async () => {
		const t = await as('treasurer');
		const own = (await t.post('/api/v1/giving-units', { kind: 'individual', personId: teen.id, name: 'Teen (individual)' })).body.id;
		expect((await t.get(`/api/v1/people/${teen.id}/giving`)).body).toMatchObject({ via: 'individual', giving: { unit: { id: own } } });
		expect((await t.get(`/api/v1/people/${head.id}/giving`)).body.giving.unit.id).toBe(unit);
	});

	it('shows pending gifts and faith promise progress', async () => {
		const t = await as('treasurer');
		const year = new Date().getFullYear();
		await q(`update fund set faith_promise = false`);
		await t.patch(`/api/v1/funds/${fund}`, { faithPromise: true });
		await t.put(`/api/v1/giving-units/${unit}/faith-promise`, { year, amountCents: 100000 });
		const env = (await t.get(`/api/v1/giving-units/${unit}`)).body.currentEnvelope;
		const b = (await t.post('/api/v1/batches', { batchDate: `${year}-02-01`, label: 'Panel open', expectedCashCents: 0, expectedCheckCents: 0 })).body.id;
		await t.post(`/api/v1/batches/${b}/entries`, { envelopeNumber: env, method: 'other', gifts: [{ fundId: fund, amountCents: 1234 }] });
		const p = (await t.get(`/api/v1/households/${household.id}/giving`)).body.giving;
		expect(p.pendingCents).toBe(1234);
		expect(p.faithPromise).toMatchObject({ promisedCents: 100000, givenCents: p.totalCents });
		await t.del(`/api/v1/batches/${b}/entries/${(await t.get(`/api/v1/batches/${b}`)).body.entries[0].entryId}`);
		await t.del(`/api/v1/batches/${b}`);
		await t.patch(`/api/v1/funds/${fund}`, { faithPromise: false });
	});

	it('never reaches a role without giving.view', async () => {
		for (const role of ['clerk', 'counter', 'deacon', 'administrator', 'visitation'] as const) {
			const c = await as(role);
			expect((await c.get(`/api/v1/people/${head.id}/giving`)).status, role).toBe(403);
			expect((await c.get(`/api/v1/households/${household.id}/giving`)).status, role).toBe(403);
		}
		const html = await (await (await as('clerk')).fetch(`/members/${head.id}`)).text();
		expect(html).not.toContain('data-panel="giving"');
		const t = await (await (await as('treasurer')).fetch(`/members/${head.id}`)).text();
		expect(t).toContain('data-panel="giving"');
	});
});
