/** Bank deposits: building, one deposit per item, locking, the difference after a void, and who may do what. */
import { describe, it, expect, beforeAll } from 'vitest';
import { as } from '../helpers/session';
import { makeHousehold, makePerson } from '../helpers/fixtures';

let fund: string;
let unit: string;
const env = 'DP' + Date.now().toString().slice(-6);

beforeAll(async () => {
	const t = await as('treasurer');
	fund = (await t.post('/api/v1/funds', { name: 'Deposit fund ' + Date.now() })).body.id;
	const h = await makeHousehold('Deposit');
	await makePerson({ householdId: h.id, householdRole: 'head' });
	unit = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: 'Deposit family', envelopeNumber: env, startDate: '2026-01-01' })).body.id;
});

async function closedOffering(cash: number, check: number) {
	const c = await as('counter');
	const b = (await c.post('/api/v1/batches', { batchDate: '2026-12-13', label: 'Deposit test', expectedCashCents: cash, expectedCheckCents: check })).body.id;
	if (cash) await c.post(`/api/v1/batches/${b}/entries`, { anonymous: true, gifts: [{ fundId: fund, amountCents: cash }] });
	if (check) await c.post(`/api/v1/batches/${b}/entries`, { envelopeNumber: env, checkNumber: '777', gifts: [{ fundId: fund, amountCents: check }] });
	expect((await c.post(`/api/v1/batches/${b}/close`)).status).toBe(200);
	return b as string;
}

describe('deposits', () => {
	it('builds a deposit from closed offerings and direct gifts, totals add up, and an item cannot be in two deposits', async () => {
		const t = await as('treasurer');
		const b = await closedOffering(3000, 15000);
		const g = (await t.post('/api/v1/gifts', { givingUnitId: unit, giftDate: '2026-12-14', checkNumber: '888', gifts: [{ fundId: fund, amountCents: 2500 }] })).body;
		const waiting = (await t.get('/api/v1/deposits/undeposited')).body.items.map((i: any) => i.id);
		expect(waiting).toEqual(expect.arrayContaining([b, g.entryId]));

		const counter = await as('counter');
		const d1 = (await counter.post('/api/v1/deposits', { depositDate: '2026-12-15' })).body.id;
		const r = await counter.put(`/api/v1/deposits/${d1}/items`, { add: { offerings: [b], gifts: [g.entryId] } });
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		expect(r.body).toMatchObject({ cashCents: 3000, checkCents: 17500, totalCents: 20500, checkCount: 2 });

		const d2 = (await t.post('/api/v1/deposits', { depositDate: '2026-12-15' })).body.id;
		expect((await t.put(`/api/v1/deposits/${d2}/items`, { add: { offerings: [b] } })).status).toBe(409);
		expect((await t.put(`/api/v1/deposits/${d2}/items`, { add: { gifts: [g.entryId] } })).status).toBe(409);
		// Taking it out of the first deposit frees it for the second.
		await counter.put(`/api/v1/deposits/${d1}/items`, { remove: { gifts: [g.entryId] } });
		expect((await t.put(`/api/v1/deposits/${d2}/items`, { add: { gifts: [g.entryId] } })).status).toBe(200);
		// Slips list checks by number and amount, never who gave them.
		const detail = (await counter.get(`/api/v1/deposits/${d1}`)).body;
		expect(JSON.stringify(detail.items)).not.toContain('Deposit family');
		const slip = await counter.fetch(`/api/v1/deposits/${d1}/slip`);
		expect(slip.status).toBe(200);
		expect(Buffer.from(await slip.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
	});

	it('locks a deposit when marked deposited (treasurer only), and shows a later void as a difference to explain', async () => {
		const t = await as('treasurer');
		const g = (await t.post('/api/v1/gifts', { givingUnitId: unit, giftDate: '2026-12-16', gifts: [{ fundId: fund, amountCents: 4000 }] })).body;
		const counter = await as('counter');
		const d = (await counter.post('/api/v1/deposits', { depositDate: '2026-12-17' })).body.id;
		await counter.put(`/api/v1/deposits/${d}/items`, { add: { gifts: [g.entryId] } });
		expect((await counter.post(`/api/v1/deposits/${d}/deposited`, { depositDate: '2026-12-17' })).status).toBe(403);
		const m = await t.post(`/api/v1/deposits/${d}/deposited`, { depositDate: '2026-12-17', bankReference: 'B-12345' });
		expect(m.status, JSON.stringify(m.body)).toBe(200);
		expect((await t.put(`/api/v1/deposits/${d}/items`, { remove: { gifts: [g.entryId] } })).status).toBe(409);
		expect((await t.del(`/api/v1/deposits/${d}`)).status).toBe(409);

		await t.post(`/api/v1/contributions/${g.contributionId}/void`, { reason: 'Check bounced after deposit' });
		const after = (await t.get(`/api/v1/deposits/${d}`)).body;
		expect(after.difference).toMatchObject({ totalCents: -4000, deposited: { totalCents: 4000 } });
		expect((await t.patch(`/api/v1/deposits/${d}/note`, { note: 'Returned check, see bank statement.' })).status).toBe(200);
		expect((await counter.patch(`/api/v1/deposits/${d}/note`, { note: 'x' })).status).toBe(403);
	});

	it('keeps deposits to giving roles, and lists them by month', async () => {
		for (const role of ['clerk', 'deacon', 'administrator', 'teacher'] as const) {
			const c = await as(role);
			expect((await c.get('/api/v1/deposits')).status, role).toBe(403);
			expect((await c.post('/api/v1/deposits', { depositDate: '2026-12-01' })).status, role).toBe(403);
		}
		expect((await (await as('pastor')).post('/api/v1/deposits', { depositDate: '2026-12-01' })).status).toBe(403);
		const list = (await (await as('pastor')).get('/api/v1/deposits?year=2026')).body;
		expect(list.months[0].month).toBe('2026-12');
	});
});
