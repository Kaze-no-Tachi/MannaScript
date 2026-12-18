import { describe, it, expect } from 'vitest';
import { as, ROLES } from '../helpers/session';
import { q, maxAuditId, auditSince } from '../helpers/db';
import { makeHousehold, fake } from '../helpers/fixtures';

async function setup() {
	const t = await as('treasurer');
	const fund = (await t.post('/api/v1/funds', { name: 'Correction fund ' + fake('c') })).body.id;
	const h = await makeHousehold();
	const unit = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: 'Correction family' })).body;
	const [imported] = await q(
		`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source, batch_ref) values ($1, $2, '2026-03-01', 5000, 'cash', 'import:servant-keeper', 'SK import') returning id`,
		[unit.id, fund]
	);
	return { t, fund, unit, imported: imported.id as string };
}

describe('no one-click deletes in giving history', () => {
	it('has no delete or edit route for a contribution, for any role', async () => {
		const { imported } = await setup();
		for (const role of ROLES) {
			const c = await as(role);
			expect([403, 405], role).toContain((await c.del(`/api/v1/contributions/${imported}`)).status);
			expect([403, 405], role).toContain((await c.patch(`/api/v1/contributions/${imported}`, { amountCents: 1 })).status);
		}
	});

	it('voids an imported gift only for the treasurer, with a reason, in one audit row, and drops it from totals', async () => {
		const { t, unit, imported } = await setup();
		expect((await t.get(`/api/v1/giving-units/${unit.id}?year=2026`)).body.totalCents).toBe(5000);
		for (const role of ['pastor', 'counter', 'clerk', 'administrator'] as const) {
			expect((await (await as(role)).post(`/api/v1/contributions/${imported}/void`, { reason: 'Not mine to fix' })).status, role).toBe(403);
		}
		expect((await t.post(`/api/v1/contributions/${imported}/void`, { reason: '' })).status).toBe(400);
		const mark = await maxAuditId();
		const r = await t.post(`/api/v1/contributions/${imported}/void`, { reason: 'Keyed twice in Servant Keeper' });
		expect(r.status).toBe(200);
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'void', entity: 'contribution', entity_id: imported });
		expect(rows[0].meta.reason).toBe('Keyed twice in Servant Keeper');
		expect(rows[0].before.amountCents).toBe(5000);
		expect(rows[0].after.deletedAt).not.toBeNull();
		const u = await t.get(`/api/v1/giving-units/${unit.id}?year=2026`);
		expect(u.body.totalCents).toBe(0);
		expect(u.body.contributions).toHaveLength(0);
		// The row is kept, only voided.
		expect((await q('select deleted_at from contribution where id = $1', [imported]))[0].deleted_at).not.toBeNull();
	});

	it('sends gifts entered in an offering back to the offering', async () => {
		const { t, fund } = await setup();
		const b = (await t.post('/api/v1/batches', { batchDate: '2026-12-20', label: 'Correction count', expectedCashCents: 1000, expectedCheckCents: 0 })).body;
		await t.post(`/api/v1/batches/${b.id}/entries`, { anonymous: true, gifts: [{ fundId: fund, amountCents: 1000 }] });
		const [g] = await q('select id from contribution where batch_id = $1', [b.id]);
		const r = await t.post(`/api/v1/contributions/${g.id}/void`, { reason: 'Wrong fund chosen' });
		expect(r.status).toBe(409);
		expect(r.body.error).toMatch(/inside that offering/);
	});

	it('shows no Remove link on the giving unit page, and a Correct action only to the treasurer on imported gifts', async () => {
		const { t, unit } = await setup();
		const html = await (await t.fetch(`/giving/${unit.id}?year=2026`, { headers: { accept: 'text/html' } })).text();
		expect(html).not.toMatch(/>Remove</);
		expect(html).toMatch(/>Correct</);
		const pastorHtml = await (await (await as('pastor')).fetch(`/giving/${unit.id}?year=2026`, { headers: { accept: 'text/html' } })).text();
		expect(pastorHtml).not.toMatch(/>Correct</);
	});
});
