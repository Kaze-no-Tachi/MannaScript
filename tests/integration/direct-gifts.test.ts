/** G1: Record a gift, a single gift outside any offering. */
import { describe, it, expect, beforeAll } from 'vitest';
import { as } from '../helpers/session';
import { count, maxAuditId, auditSince, one } from '../helpers/db';
import { makeHousehold, makePerson } from '../helpers/fixtures';

let fund: string;
let fund2: string;
let unit: string;
const env = 'DG' + Date.now().toString().slice(-6);

beforeAll(async () => {
	const t = await as('treasurer');
	fund = (await t.post('/api/v1/funds', { name: 'Direct tithes ' + Date.now() })).body.id;
	fund2 = (await t.post('/api/v1/funds', { name: 'Direct missions ' + Date.now() })).body.id;
	const h = await makeHousehold('Mailed');
	await makePerson({ householdId: h.id, householdRole: 'head' });
	unit = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: 'Mailed check family', envelopeNumber: env, startDate: '2026-01-01' })).body.id;
});

describe('Record a gift', () => {
	it('creates no offering, counts in totals at once, and writes one audit row', async () => {
		const t = await as('treasurer');
		const before = (await t.get(`/api/v1/giving-units/${unit}?year=2026`)).body.totalCents;
		const batches = await count('giving_batch');
		const mark = await maxAuditId();
		const r = await t.post('/api/v1/gifts', { givingUnitId: unit, giftDate: '2026-11-18', checkNumber: '2207', notes: 'Came by mail', gifts: [{ fundId: fund, amountCents: 15000 }, { fundId: fund2, amountCents: 2500 }] });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		expect(r.body).toMatchObject({ name: 'Mailed check family', envelopeNumber: env, method: 'check', totalCents: 17500, gifts: 2 });
		expect(await count('giving_batch')).toBe(batches);
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'create', entity: 'direct_gift', entity_id: r.body.entryId });
		const lines = await one(`select count(*)::int as n, bool_and(batch_id is null) as no_batch, bool_and(source = 'direct') as direct from contribution where entry_id = $1`, [r.body.entryId]);
		expect(lines).toMatchObject({ n: 2, no_batch: true, direct: true });

		const u = (await t.get(`/api/v1/giving-units/${unit}?year=2026`)).body;
		expect(u.totalCents).toBe(before + 17500);
		expect(u.pending).toHaveLength(0);
		const mine = u.contributions.filter((c: any) => c.giftDate === '2026-11-18');
		expect(mine.map((c: any) => [c.source, c.batchRef, c.checkNumber])).toEqual([['direct', null, '2207'], ['direct', null, '2207']]);
		// The page shows it as Direct.
		const html = await (await t.fetch(`/giving/${unit}?year=2026`)).text();
		expect(html).toContain('>Direct<');
	});

	it('lists it under Gifts outside offerings with totals by method', async () => {
		const t = await as('treasurer');
		await t.post('/api/v1/gifts', { givingUnitId: unit, giftDate: '2026-11-20', gifts: [{ fundId: fund, amountCents: 4000 }] });
		await t.post('/api/v1/gifts', { givingUnitId: unit, giftDate: '2026-11-21', method: 'other', gifts: [{ fundId: fund, amountCents: 1000 }] });
		const l = (await (await as('pastor')).get('/api/v1/gifts?from=2026-11-18&to=2026-11-21')).body;
		const mine = l.entries.filter((e: any) => e.givingUnitId === unit);
		expect(mine.map((e: any) => [e.giftDate, e.method, e.checkNumber, e.totalCents])).toEqual([
			['2026-11-18', 'check', '2207', 17500],
			['2026-11-20', 'cash', null, 4000],
			['2026-11-21', 'other', null, 1000]
		]);
		expect(l.totals.checkCents).toBeGreaterThanOrEqual(17500);
		expect(l.totals.totalCents).toBe(l.totals.cashCents + l.totals.checkCents + l.totals.otherCents);
		const outside = (await t.get('/api/v1/gifts?from=2026-11-19&to=2026-11-19')).body.entries.filter((e: any) => e.givingUnitId === unit);
		expect(outside).toHaveLength(0);
		const page = await (await t.fetch('/giving/offerings/direct?from=2026-11-18&to=2026-11-21')).text();
		expect(page).toContain('Mailed check family');
	});

	it('finds the giver by envelope number or name', async () => {
		const t = await as('treasurer');
		expect((await t.get(`/api/v1/givers?q=${env}`)).body[0]).toMatchObject({ id: unit, envelopeNumber: env });
		expect((await t.get('/api/v1/givers?q=mailed check')).body.map((g: any) => g.id)).toContain(unit);
		expect((await (await as('counter')).get(`/api/v1/givers?q=${env}`)).status).toBe(403);
	});

	it('is for the Treasurer only, and only the Treasurer corrects it, with a reason', async () => {
		for (const role of ['counter', 'pastor', 'clerk'] as const) {
			expect((await (await as(role)).post('/api/v1/gifts', { givingUnitId: unit, giftDate: '2026-11-22', gifts: [{ fundId: fund, amountCents: 100 }] })).status, role).toBe(403);
		}
		const t = await as('treasurer');
		const g = (await t.post('/api/v1/gifts', { givingUnitId: unit, giftDate: '2026-11-22', gifts: [{ fundId: fund, amountCents: 9900 }] })).body;
		expect((await (await as('pastor')).post(`/api/v1/contributions/${g.contributionId}/void`, { reason: 'Wrong amount typed' })).status).toBe(403);
		expect((await t.post(`/api/v1/contributions/${g.contributionId}/void`, { reason: '' })).status).toBe(400);
		const before = (await t.get(`/api/v1/giving-units/${unit}?year=2026`)).body.totalCents;
		const mark = await maxAuditId();
		expect((await t.post(`/api/v1/contributions/${g.contributionId}/void`, { reason: 'Should have been $99.00' })).status).toBe(200);
		expect(await auditSince(mark)).toHaveLength(1);
		expect((await t.get(`/api/v1/giving-units/${unit}?year=2026`)).body.totalCents).toBe(before - 9900);
		// Voided gifts leave the deposit list.
		expect((await t.get('/api/v1/gifts?from=2026-11-22&to=2026-11-22')).body.entries.filter((e: any) => e.givingUnitId === unit)).toHaveLength(0);
	});

	it('handles a payment that bought something exactly as offering entry does', async () => {
		const t = await as('treasurer');
		const r = await t.post('/api/v1/gifts', { givingUnitId: unit, giftDate: '2026-04-12', checkNumber: '501', gifts: [{ fundId: fund2, amountCents: 10000 }], benefit: { description: 'Two banquet dinners', valueCents: 4000 } });
		expect(r.status).toBe(201);
		expect(r.body.disclosure).toBe(true);
		const pdf = await t.fetch(`/api/v1/contributions/${r.body.contributionId}/receipt`);
		expect(pdf.status).toBe(200);
		const split = await t.post('/api/v1/gifts', { givingUnitId: unit, giftDate: '2026-04-12', gifts: [{ fundId: fund, amountCents: 100 }, { fundId: fund2, amountCents: 100 }], benefit: { description: 'Dinner', valueCents: 50 } });
		expect(split.status).toBe(400);
		const missing = await t.post('/api/v1/gifts', { giftDate: '2026-04-12', gifts: [{ fundId: fund, amountCents: 100 }] });
		expect(missing.status).toBe(400);
		expect(missing.body.issues[0].message).toMatch(/Pick the giver/);
	});
});
