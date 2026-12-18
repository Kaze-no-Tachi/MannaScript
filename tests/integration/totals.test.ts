import { describe, it, expect } from 'vitest';
import { as } from '../helpers/session';
import { makeHousehold, makePerson, fake } from '../helpers/fixtures';

describe('giving totals count only closed offerings and imported history', () => {
	it('leaves an open offering out of totals until it is closed', async () => {
		const t = await as('treasurer');
		const fund = (await t.post('/api/v1/funds', { name: 'Totals fund ' + fake('f') })).body.id;
		const h = await makeHousehold();
		await makePerson({ householdId: h.id, householdRole: 'head' });
		const envelope = 'TT' + Date.now().toString().slice(-6);
		const unit = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: 'Totals family', envelopeNumber: envelope, startDate: '2026-01-01' })).body;
		const b = (await t.post('/api/v1/batches', { batchDate: '2026-12-20', label: 'Totals count', expectedCashCents: 0, expectedCheckCents: 7500 })).body;
		await t.post(`/api/v1/batches/${b.id}/entries`, { envelopeNumber: envelope, checkNumber: '77', gifts: [{ fundId: fund, amountCents: 7500 }] });

		const open = await t.get(`/api/v1/giving-units/${unit.id}?year=2026`);
		expect(open.body.totalCents).toBe(0);
		expect(open.body.contributions).toHaveLength(0);
		expect(open.body.pending).toEqual([expect.objectContaining({ amountCents: 7500, batchId: b.id, batchLabel: 'Totals count' })]);
		const listOpen = (await t.get(`/api/v1/giving-units?year=2026&q=${envelope}`)).body[0];
		expect(listOpen.yearTotalCents).toBe(0);
		const fundOpen = (await t.get('/api/v1/reports/funds?year=2026')).body.funds.find((f: any) => f.fundId === fund);
		expect(fundOpen.totalCents).toBe(0);

		expect((await t.post(`/api/v1/batches/${b.id}/close`)).status).toBe(200);
		const closed = await t.get(`/api/v1/giving-units/${unit.id}?year=2026`);
		expect(closed.body.totalCents).toBe(7500);
		expect(closed.body.pending).toHaveLength(0);
		expect((await t.get(`/api/v1/giving-units?year=2026&q=${envelope}`)).body[0].yearTotalCents).toBe(7500);
		expect((await t.get('/api/v1/reports/funds?year=2026')).body.funds.find((f: any) => f.fundId === fund).totalCents).toBe(7500);

		// Reopening takes it back out until it closes again.
		await t.post(`/api/v1/batches/${b.id}/reopen`, { reason: 'Checking a figure' });
		expect((await t.get(`/api/v1/giving-units/${unit.id}?year=2026`)).body.totalCents).toBe(0);
	});
});
