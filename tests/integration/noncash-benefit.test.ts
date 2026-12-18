/** Phase 2, P2: noncash gifts (Form 8283 notes) and quid pro quo payments (IRC 6115 receipt at the time of the gift). */
import { describe, it, expect, beforeAll } from 'vitest';
import { as } from '../helpers/session';
import { one } from '../helpers/db';
import { makeHousehold, makePerson } from '../helpers/fixtures';

let fund: string;
let unit: string;
const env = 'NB' + Date.now().toString().slice(-6);

beforeAll(async () => {
	const t = await as('treasurer');
	fund = (await t.post('/api/v1/funds', { name: 'Noncash test fund ' + Date.now() })).body.id;
	const h = await makeHousehold('Banquet');
	await makePerson({ householdId: h.id, householdRole: 'head' });
	unit = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: 'Banquet family', envelopeNumber: env, startDate: '2026-01-01' })).body.id;
});

async function pdf(path: string, role: Parameters<typeof as>[0] = 'treasurer') {
	const res = await (await as(role)).fetch(path);
	return { status: res.status, buf: Buffer.from(await res.arrayBuffer()) };
}

describe('noncash gifts', () => {
	it('records a description with no amount, keeps it out of totals, and shows the right Form 8283 note', async () => {
		const t = await as('treasurer');
		const before = (await t.get(`/api/v1/giving-units/${unit}?year=2026`)).body.totalCents;
		const small = await t.post(`/api/v1/giving-units/${unit}/noncash`, { giftDate: '2026-06-07', fundId: fund, description: 'Box of hymnals', estimate: 'under_500' });
		expect(small.status, JSON.stringify(small.body)).toBe(201);
		expect(small.body).toMatchObject({ amountCents: 0, method: 'noncash', note: null, envelopeNumber: env });
		const mid = await t.post(`/api/v1/giving-units/${unit}/noncash`, { giftDate: '2026-06-14', fundId: fund, description: 'Used piano', estimate: '500_5000' });
		expect(mid.body.note).toMatch(/Form 8283/);
		const big = await t.post(`/api/v1/giving-units/${unit}/noncash`, { giftDate: '2026-06-21', fundId: fund, description: '2014 passenger van', estimate: 'over_5000' });
		expect(big.body.note).toMatch(/Section B, Part V/);
		expect(big.body.note).toMatch(/Form 8282/);

		const u = (await t.get(`/api/v1/giving-units/${unit}?year=2026`)).body;
		expect(u.totalCents).toBe(before);
		const van = u.contributions.find((c: any) => c.noncashDescription === '2014 passenger van');
		expect(van).toMatchObject({ amountCents: 0, method: 'noncash', noncashEstimate: 'over_5000' });
		expect(van.noncashNote).toMatch(/qualified appraisal/);
		expect(u.contributions.find((c: any) => c.noncashDescription === 'Box of hymnals').noncashNote).toBeNull();
	});

	it('needs a description, and only the treasurer records one', async () => {
		const t = await as('treasurer');
		expect((await t.post(`/api/v1/giving-units/${unit}/noncash`, { giftDate: '2026-06-07', fundId: fund, description: '' })).status).toBe(400);
		expect((await t.post(`/api/v1/giving-units/${unit}/noncash`, { giftDate: '2026-06-07', fundId: fund, description: 'Chairs', estimate: 'a lot' })).status).toBe(400);
		expect((await (await as('pastor')).post(`/api/v1/giving-units/${unit}/noncash`, { giftDate: '2026-06-07', fundId: fund, description: 'Chairs' })).status).toBe(403);
		expect((await (await as('counter')).post(`/api/v1/giving-units/${unit}/noncash`, { giftDate: '2026-06-07', fundId: fund, description: 'Chairs' })).status).toBe(403);
	});

	it('can be corrected (voided with a reason) like an imported gift', async () => {
		const t = await as('treasurer');
		const g = (await t.post(`/api/v1/giving-units/${unit}/noncash`, { giftDate: '2026-07-05', fundId: fund, description: 'Recorded on the wrong family' })).body;
		expect((await t.post(`/api/v1/contributions/${g.id}/void`, { reason: 'Belongs to another family' })).status).toBe(200);
		const u = (await t.get(`/api/v1/giving-units/${unit}?year=2026`)).body;
		expect(u.contributions.find((c: any) => c.id === g.id)).toBeUndefined();
	});
});

describe('payments that bought something (quid pro quo)', () => {
	async function batch(cash: number, checks: number) {
		const c = await as('counter');
		return { c, id: (await c.post('/api/v1/batches', { batchDate: '2026-04-12', label: 'Missions banquet', expectedCashCents: cash, expectedCheckCents: checks })).body.id as string };
	}

	it('flags a banquet ticket over $75, offers the receipt right away, and shows the deductible part', async () => {
		const { c, id } = await batch(0, 10000);
		const r = await c.post(`/api/v1/batches/${id}/entries`, { envelopeNumber: env, checkNumber: '5150', gifts: [{ fundId: fund, amountCents: 10000 }], benefit: { description: 'Two banquet dinners', valueCents: 4000 } });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		expect(r.body.disclosure).toBe(true);
		const row = await one('select benefit_description, benefit_value_cents, benefit_token from contribution where id = $1', [r.body.contributionId]);
		expect(row).toMatchObject({ benefit_description: 'Two banquet dinners', benefit_token: false });
		expect(Number(row.benefit_value_cents)).toBe(4000);

		// The counter at the table can print it while the offering is open.
		const receipt = await pdf(`/api/v1/contributions/${r.body.contributionId}/receipt`, 'counter');
		expect(receipt.status, receipt.buf.toString().slice(0, 300)).toBe(200);
		expect(receipt.buf.subarray(0, 5).toString()).toBe('%PDF-');

		const detail = (await c.get(`/api/v1/batches/${id}`)).body;
		expect(detail.entries[0].benefit).toMatchObject({ description: 'Two banquet dinners', valueCents: 4000, status: { disclosure: true, deductibleCents: 6000 } });
		expect((await c.post(`/api/v1/batches/${id}/close`)).status).toBe(200);

		// Closed: the counter no longer sees it; the treasurer and pastor do, on the unit page too.
		expect((await pdf(`/api/v1/contributions/${r.body.contributionId}/receipt`, 'counter')).status).toBe(404);
		expect((await pdf(`/api/v1/contributions/${r.body.contributionId}/receipt`, 'pastor')).status).toBe(200);
		expect((await pdf(`/api/v1/contributions/${r.body.contributionId}/receipt`, 'clerk')).status).toBe(403);
		const u = (await (await as('treasurer')).get(`/api/v1/giving-units/${unit}?year=2026`)).body;
		expect(u.contributions.find((x: any) => x.id === r.body.contributionId).benefit.status).toMatchObject({ disclosure: true, deductibleCents: 6000 });
	});

	it('does not flag a low-cost logo item or a 2% token, and gives no receipt for them', async () => {
		const { c, id } = await batch(25000, 0);
		const mug = await c.post(`/api/v1/batches/${id}/entries`, { envelopeNumber: env, gifts: [{ fundId: fund, amountCents: 10000 }], benefit: { description: 'Church mug', valueCents: 1200, token: true } });
		expect(mug.body.disclosure).toBe(false);
		const token = await c.post(`/api/v1/batches/${id}/entries`, { envelopeNumber: env, gifts: [{ fundId: fund, amountCents: 15000 }], benefit: { description: 'Bookmark', valueCents: 300 } });
		expect(token.body.disclosure).toBe(false);
		const detail = (await c.get(`/api/v1/batches/${id}`)).body;
		for (const e of detail.entries) expect(e.benefit.status.insubstantial).toBe(true);
		expect((await pdf(`/api/v1/contributions/${mug.body.contributionId}/receipt`, 'counter')).status).toBe(400);
	});

	it('does not flag $75 or less, but still records the value', async () => {
		const { c, id } = await batch(7500, 0);
		const r = await c.post(`/api/v1/batches/${id}/entries`, { envelopeNumber: env, gifts: [{ fundId: fund, amountCents: 7500 }], benefit: { description: 'Banquet dinner', valueCents: 2500 } });
		expect(r.body.disclosure).toBe(false);
		expect((await c.get(`/api/v1/batches/${id}`)).body.entries[0].benefit.status).toMatchObject({ disclosure: false, insubstantial: false, deductibleCents: 5000 });
	});

	it('refuses a benefit on loose cash, across several funds, or worth more than the payment', async () => {
		const { c, id } = await batch(0, 0);
		const loose = await c.post(`/api/v1/batches/${id}/entries`, { anonymous: true, gifts: [{ fundId: fund, amountCents: 10000 }], benefit: { description: 'Dinner', valueCents: 2000 } });
		expect(loose.status).toBe(400);
		expect(loose.body.issues[0].message).toMatch(/envelope number/);
		const t = await as('treasurer');
		const fund2 = (await t.post('/api/v1/funds', { name: 'Second fund ' + Date.now() })).body.id;
		const split = await c.post(`/api/v1/batches/${id}/entries`, { envelopeNumber: env, gifts: [{ fundId: fund, amountCents: 10000 }, { fundId: fund2, amountCents: 100 }], benefit: { description: 'Dinner', valueCents: 2000 } });
		expect(split.body.issues[0].message).toMatch(/on its own, to one fund/);
		const over = await c.post(`/api/v1/batches/${id}/entries`, { envelopeNumber: env, gifts: [{ fundId: fund, amountCents: 1000 }], benefit: { description: 'Dinner', valueCents: 2000 } });
		expect(over.body.issues[0].message).toMatch(/cannot be more than the payment/);
	});
});
