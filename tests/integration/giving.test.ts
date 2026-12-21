import { describe, it, expect } from 'vitest';
import { as } from '../helpers/session';
import { q } from '../helpers/db';
import { makeHousehold, makePerson } from '../helpers/fixtures';

// Letters first, unique to this run: plain numbers here collided with the giving panel's "next free
// number" (the highest number plus one), which another file claims while this one runs.
const RUN = Date.now().toString(36).slice(-5).toUpperCase();
let envSeq = 0;
const nextEnvelope = () => `GV${RUN}${envSeq++}`;

async function makeUnit(envelopeNumber = nextEnvelope(), startDate = '2025-01-01') {
	const h = await makeHousehold();
	await makePerson({ householdId: h.id, householdRole: 'head' });
	const t = await as('treasurer');
	const r = await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: h.name.replace(' household', ' family'), envelopeNumber, startDate });
	if (r.status !== 201) throw new Error(JSON.stringify(r.body));
	return { unit: r.body, household: h, envelopeNumber };
}

describe('giving units and envelope numbers', () => {
	it('keeps the envelope history when a unit gets a new number', async () => {
		const { unit } = await makeUnit('G187', '2025-01-01');
		const t = await as('treasurer');
		expect((await t.post(`/api/v1/giving-units/${unit.id}/envelopes`, { envelopeNumber: 'G214', startDate: '2026-01-01' })).status).toBe(201);
		const u = await t.get(`/api/v1/giving-units/${unit.id}`);
		expect(u.body.currentEnvelope).toBe('G214');
		expect(u.body.assignments.map((a: any) => [a.envelopeNumber, a.startDate, a.endDate])).toEqual([
			['G214', '2026-01-01', null],
			['G187', '2025-01-01', '2025-12-31']
		]);
		expect((await t.get('/api/v1/envelopes/G187?date=2025-06-01')).body.name).toBe(unit.name);
		expect((await t.get('/api/v1/envelopes/G187?date=2026-06-01')).status).toBe(404);
	});

	it('does not reissue a retired number in the same calendar year or share a live one', async () => {
		const a = await makeUnit();
		const b = await makeUnit();
		const t = await as('treasurer');
		expect((await t.post(`/api/v1/giving-units/${b.unit.id}/envelopes`, { envelopeNumber: a.envelopeNumber, startDate: '2026-03-01' })).status).toBe(409);
		await t.post(`/api/v1/giving-units/${a.unit.id}/envelopes`, { envelopeNumber: nextEnvelope(), startDate: '2026-02-01' });
		const again = await t.post(`/api/v1/giving-units/${b.unit.id}/envelopes`, { envelopeNumber: a.envelopeNumber, startDate: '2026-05-01' });
		expect(again.status).toBe(409);
		expect(again.body.error).toMatch(/same calendar year/);
		expect((await t.post(`/api/v1/giving-units/${b.unit.id}/envelopes`, { envelopeNumber: a.envelopeNumber, startDate: '2027-01-01' })).status).toBe(201);
	});

	it('lets a counter see a name for an envelope and nothing more', async () => {
		const { unit, envelopeNumber } = await makeUnit(nextEnvelope(), '2020-01-01');
		const counter = await as('counter');
		const r = await counter.get('/api/v1/envelopes/' + envelopeNumber);
		expect(r.body).toEqual({ envelopeNumber, name: unit.name });
		expect((await counter.get('/api/v1/giving-units')).status).toBe(403);
		expect((await counter.get(`/api/v1/giving-units/${unit.id}`)).status).toBe(403);
		expect((await counter.get('/api/v1/reports/funds')).status).toBe(403);
		const people = await counter.get('/api/v1/people');
		expect(people.status).toBe(200);
		for (const row of people.body) expect(Object.keys(row).sort()).toEqual(['envelopeNumber', 'firstName', 'id', 'lastName', 'preferredName']);
		expect((await counter.get(`/api/v1/people/${people.body[0].id}`)).status).toBe(403);
	});

	it('keeps giving away from the clerk on every route', async () => {
		const { unit, household } = await makeUnit();
		const f = await (await as('treasurer')).post('/api/v1/funds', { name: 'Clerk-proof fund ' + Date.now() });
		const [c] = await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source, envelope_number) values ($1, $2, '2026-01-04', 5000, 'cash', 'test', '1') returning id`, [unit.id, f.body.id]);
		const clerk = await as('clerk');
		for (const path of ['/api/v1/giving-units', `/api/v1/giving-units/${unit.id}`, '/api/v1/funds', '/api/v1/reports/funds', `/api/v1/contributions/${c.id}`, '/api/v1/envelopes/1']) {
			expect((await clerk.get(path)).status, path).toBe(403);
		}
		const members = await clerk.get(`/api/v1/households/${household.id}`);
		const profile = await clerk.get(`/api/v1/people/${members.body.members[0].id}`);
		expect(profile.body.givingUnit).toBeNull();
		const text = JSON.stringify([members.body, profile.body, (await clerk.get('/api/v1/people')).body]);
		expect(text).not.toMatch(/envelope|amount_?cents|contribution/i);
		expect((await clerk.get(`/api/v1/audit?entity=giving_unit&entityId=${unit.id}`)).status).toBe(403);
	});

	it('reports fund totals by month', async () => {
		const { unit } = await makeUnit();
		const t = await as('treasurer');
		const f = await t.post('/api/v1/funds', { name: 'Report fund ' + Date.now(), deductible: true });
		await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values
			($1, $2, '2024-03-03', 10000, 'check', 'test'), ($1, $2, '2024-03-10', 2500, 'cash', 'test'), ($1, $2, '2023-07-02', 4000, 'cash', 'test'), ($1, $2, '2024-05-05', -500, 'other', 'test')`, [unit.id, f.body.id]);
		const r = await t.get('/api/v1/reports/funds?year=2024');
		const row = r.body.funds.find((x: any) => x.fundId === f.body.id);
		expect(row.months[2]).toBe(12500);
		expect(row.months[4]).toBe(-500);
		expect(row.totalCents).toBe(12000);
		expect(row.priorYearCents).toBe(4000);
		const pastor = await as('pastor');
		expect((await pastor.get('/api/v1/reports/funds?year=2024')).status).toBe(200);
		expect((await pastor.post('/api/v1/funds', { name: 'Pastor fund' })).status).toBe(403);
	});
});
