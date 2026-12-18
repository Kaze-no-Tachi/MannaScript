import { describe, it, expect, beforeAll } from 'vitest';
import { as, base, userOf } from '../helpers/session';
import { Client, totp } from '../helpers/client';
import { count, one, maxAuditId, auditSince } from '../helpers/db';
import { makeHousehold, makePerson } from '../helpers/fixtures';

let fund: string;
let fund2: string;
const env = { a: 'BT' + Date.now().toString().slice(-5), b: 'BU' + Date.now().toString().slice(-5) };
let unitA: string;

beforeAll(async () => {
	const t = await as('treasurer');
	fund = (await t.post('/api/v1/funds', { name: 'Batch tithes ' + Date.now() })).body.id;
	fund2 = (await t.post('/api/v1/funds', { name: 'Batch missions ' + Date.now() })).body.id;
	for (const [k, n] of Object.entries(env)) {
		const h = await makeHousehold('Batch');
		await makePerson({ householdId: h.id, householdRole: 'head' });
		const u = await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: `Batch family ${k}`, envelopeNumber: n, startDate: '2026-01-01' });
		if (k === 'a') unitA = u.body.id;
	}
});

async function openBatch(c: Client, cash: number, checks: number, date = '2026-12-20') {
	const r = await c.post('/api/v1/batches', { batchDate: date, label: 'Sunday morning', expectedCashCents: cash, expectedCheckCents: checks });
	expect(r.status, JSON.stringify(r.body)).toBe(201);
	return r.body.id as string;
}

describe('counting a batch', () => {
	it('enters gifts by envelope, closes only when balanced, and then locks', async () => {
		const counter = await as('counter');
		const id = await openBatch(counter, 2500, 15000);
		const look = await counter.get(`/api/v1/envelopes/${env.a}?date=2026-12-20`);
		expect(look.body.name).toBe('Batch family a');

		const e1 = await counter.post(`/api/v1/batches/${id}/entries`, { envelopeNumber: env.a, method: 'check', checkNumber: '1201', gifts: [{ fundId: fund, amountCents: 10000 }, { fundId: fund2, amountCents: 5000 }] });
		expect(e1.status, JSON.stringify(e1.body)).toBe(201);
		expect(e1.body.name).toBe('Batch family a');
		expect((await counter.post(`/api/v1/batches/${id}/entries`, { envelopeNumber: 'NOPE99', method: 'cash', gifts: [{ fundId: fund, amountCents: 100 }] })).status).toBe(422);
		const close1 = await counter.post(`/api/v1/batches/${id}/close`);
		expect(close1.status).toBe(409);
		expect(close1.body.error).toMatch(/Cash entered is under the count by 25.00/);

		expect((await counter.post(`/api/v1/batches/${id}/entries`, { anonymous: true, method: 'cash', gifts: [{ fundId: fund, amountCents: 2500 }] })).status).toBe(201);
		const detail = await counter.get(`/api/v1/batches/${id}`);
		expect(detail.body.summary).toMatchObject({ cashCents: 2500, checkCents: 15000, balanced: true, problems: [] });
		expect(detail.body.entries).toHaveLength(2);

		const closed = await counter.post(`/api/v1/batches/${id}/close`);
		expect(closed.status).toBe(200);
		// Once closed, the counter cannot see it or change it, and the treasurer cannot add to it.
		expect((await counter.get(`/api/v1/batches/${id}`)).status).toBe(404);
		expect((await counter.get('/api/v1/batches')).body.map((b: any) => b.id)).not.toContain(id);
		const t = await as('treasurer');
		expect((await t.get(`/api/v1/batches/${id}`)).body.batch.status).toBe('closed');
		expect((await t.post(`/api/v1/batches/${id}/entries`, { anonymous: true, method: 'cash', gifts: [{ fundId: fund, amountCents: 100 }] })).status).toBe(409);

		// The gifts are now giving history for the unit, with the envelope in use on the batch date.
		const u = await t.get(`/api/v1/giving-units/${unitA}?year=2026`);
		expect(u.body.contributions.filter((c: any) => c.giftDate === '2026-12-20').map((c: any) => [c.envelopeNumber, c.amountCents, c.batchRef]).sort((x: any, y: any) => x[1] - y[1])).toEqual([
			[env.a, 5000, 'Sunday morning'],
			[env.a, 10000, 'Sunday morning']
		]);
	});

	it('shows a counter only the open batches they opened, and never giving history', async () => {
		const t = await as('treasurer');
		const theirs = await openBatch(t, 0, 0);
		const counter = await as('counter');
		expect((await counter.get(`/api/v1/batches/${theirs}`)).status).toBe(404);
		expect((await counter.post(`/api/v1/batches/${theirs}/entries`, { anonymous: true, method: 'cash', gifts: [{ fundId: fund, amountCents: 100 }] })).status).toBe(404);
		expect((await counter.get(`/api/v1/giving-units/${unitA}`)).status).toBe(403);
		expect((await counter.get('/api/v1/reports/funds')).status).toBe(403);
		const clerk = await as('clerk');
		expect((await clerk.get('/api/v1/batches')).status).toBe(403);
		expect((await clerk.get(`/api/v1/batches/${theirs}`)).status).toBe(403);
		const pastor = await as('pastor');
		expect((await pastor.get(`/api/v1/batches/${theirs}`)).status).toBe(200);
		expect((await pastor.post(`/api/v1/batches/${theirs}/entries`, { anonymous: true, method: 'cash', gifts: [{ fundId: fund, amountCents: 100 }] })).status).toBe(403);
	});

	it('needs the treasurer and a written reason to reopen, and logs the reason', async () => {
		const counter = await as('counter');
		const id = await openBatch(counter, 1000, 0);
		await counter.post(`/api/v1/batches/${id}/entries`, { anonymous: true, method: 'cash', gifts: [{ fundId: fund, amountCents: 1000 }] });
		expect((await counter.post(`/api/v1/batches/${id}/close`)).status).toBe(200);
		expect((await counter.post(`/api/v1/batches/${id}/reopen`, { reason: 'Counted wrong' })).status).toBe(403);
		const t = await as('treasurer');
		expect((await t.post(`/api/v1/batches/${id}/reopen`, { reason: '' })).status).toBe(400);
		const mark = await maxAuditId();
		const r = await t.post(`/api/v1/batches/${id}/reopen`, { reason: 'A $20 check was keyed as cash' });
		expect(r.status).toBe(200);
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'reopen', entity: 'giving_batch', entity_id: id });
		expect(rows[0].meta.reason).toBe('A $20 check was keyed as cash');
		expect((await t.get(`/api/v1/batches/${id}`)).body.batch).toMatchObject({ status: 'open', reopenCount: 1 });
	});

	it('uses the envelope number in use on the batch date', async () => {
		const t = await as('treasurer');
		const h = await makeHousehold('Renumber');
		const old = 'RN' + Date.now().toString().slice(-5);
		const neu = 'RM' + Date.now().toString().slice(-5);
		const u = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: 'Renumbered family', envelopeNumber: old, startDate: '2026-01-01' })).body;
		await t.post(`/api/v1/giving-units/${u.id}/envelopes`, { envelopeNumber: neu, startDate: '2027-01-01' });
		const dec = await openBatch(t, 0, 0, '2026-12-27');
		expect((await t.post(`/api/v1/batches/${dec}/entries`, { envelopeNumber: old, method: 'other', gifts: [{ fundId: fund, amountCents: 500 }] })).status).toBe(201);
		const jan = await openBatch(t, 0, 0, '2027-01-03');
		expect((await t.post(`/api/v1/batches/${jan}/entries`, { envelopeNumber: old, method: 'other', gifts: [{ fundId: fund, amountCents: 500 }] })).status).toBe(422);
		expect((await t.post(`/api/v1/batches/${jan}/entries`, { envelopeNumber: neu, method: 'other', gifts: [{ fundId: fund, amountCents: 500 }] })).status).toBe(201);
		const rows = await one(`select string_agg(envelope_number || '@' || gift_date, ',' order by gift_date) as s from contribution where giving_unit_id = $1`, [u.id]);
		expect(rows.s).toBe(`${old}@2026-12-27,${neu}@2027-01-03`);
	});
});

describe('the method follows what was typed', () => {
	it('saves a gift with a check number as a check, and one without as cash; other only when asked', async () => {
		const t = await as('treasurer');
		const id = await openBatch(t, 0, 0);
		await t.post(`/api/v1/batches/${id}/entries`, { envelopeNumber: env.a, checkNumber: '4001', gifts: [{ fundId: fund, amountCents: 1000 }] });
		await t.post(`/api/v1/batches/${id}/entries`, { envelopeNumber: env.a, gifts: [{ fundId: fund, amountCents: 2000 }] });
		await t.post(`/api/v1/batches/${id}/entries`, { anonymous: true, gifts: [{ fundId: fund, amountCents: 300 }] });
		await t.post(`/api/v1/batches/${id}/entries`, { envelopeNumber: env.a, method: 'other', checkNumber: '999', gifts: [{ fundId: fund, amountCents: 4000 }] });
		const rows = await (await import('../helpers/db')).q('select amount_cents, method, check_number from contribution where batch_id = $1 order by amount_cents', [id]);
		expect(rows.map((r) => [Number(r.amount_cents), r.method, r.check_number])).toEqual([
			[300, 'cash', null],
			[1000, 'check', '4001'],
			[2000, 'cash', null],
			[4000, 'other', null]
		]);
	});

	it('answers in plain words without field names', async () => {
		const t = await as('treasurer');
		const id = await openBatch(t, 0, 0);
		const noAmount = await t.post(`/api/v1/batches/${id}/entries`, { envelopeNumber: env.a, gifts: [] });
		expect(noAmount.status).toBe(400);
		expect(noAmount.body.issues.map((i: any) => i.message)).toEqual(['Enter an amount.']);
		const noEnvelope = await t.post(`/api/v1/batches/${id}/entries`, { gifts: [{ fundId: fund, amountCents: 100 }] });
		expect(noEnvelope.body.issues.map((i: any) => i.message)).toEqual(['Type the envelope number, or tick Loose cash.']);
		const unknown = await t.post(`/api/v1/batches/${id}/entries`, { envelopeNumber: 'ZZ999', gifts: [{ fundId: fund, amountCents: 100 }] });
		expect(unknown.status).toBe(422);
		expect(unknown.body.error).not.toMatch(/envelopeNumber|checkNumber|fundId/);
	});
});

describe('second counter', () => {
	it('is required when the treasurer turns it on, and must be a different counter', async () => {
		const t = await as('treasurer');
		expect((await t.patch('/api/v1/settings/giving', { secondCounterRequired: true })).status).toBe(200);
		try {
			const counter = await as('counter');
			const id = await openBatch(counter, 0, 3000);
			await counter.post(`/api/v1/batches/${id}/entries`, { envelopeNumber: env.b, method: 'check', checkNumber: '77', gifts: [{ fundId: fund, amountCents: 3000 }] });
			const blocked = await counter.post(`/api/v1/batches/${id}/close`);
			expect(blocked.status).toBe(409);
			expect(blocked.body.error).toMatch(/second counter/);

			const me = userOf('counter');
			expect((await counter.post(`/api/v1/batches/${id}/sign-off`, { email: me.email, password: me.password, code: totp(me.totp!) })).status).toBe(400);
			const clerk = userOf('clerk');
			expect((await counter.post(`/api/v1/batches/${id}/sign-off`, { email: clerk.email, password: clerk.password })).status).toBe(400);
			const tr = userOf('treasurer');
			expect((await counter.post(`/api/v1/batches/${id}/sign-off`, { email: tr.email, password: tr.password })).status).toBe(400);
			const ok = await counter.post(`/api/v1/batches/${id}/sign-off`, { email: tr.email, password: tr.password, code: totp(tr.totp!) });
			expect(ok.status, JSON.stringify(ok.body)).toBe(200);
			expect(ok.body.secondCounterName).toBe('Test Treasurer');

			// Changing the gifts afterwards clears the sign-off.
			await counter.post(`/api/v1/batches/${id}/entries`, { anonymous: true, method: 'other', gifts: [{ fundId: fund, amountCents: 100 }] });
			expect((await counter.get(`/api/v1/batches/${id}`)).body.batch.secondSignedAt).toBeNull();
			await counter.post(`/api/v1/batches/${id}/sign-off`, { email: tr.email, password: tr.password, code: totp(tr.totp!) });
			expect((await counter.post(`/api/v1/batches/${id}/close`)).status).toBe(200);
		} finally {
			await t.patch('/api/v1/settings/giving', { secondCounterRequired: false });
		}
	});
});

describe('deposit report', () => {
	it('prints for the treasurer', async () => {
		const t = await as('treasurer');
		const id = await openBatch(t, 1500, 2000);
		await t.post(`/api/v1/batches/${id}/entries`, { envelopeNumber: env.a, method: 'check', checkNumber: '305', gifts: [{ fundId: fund, amountCents: 2000 }] });
		await t.post(`/api/v1/batches/${id}/entries`, { anonymous: true, method: 'cash', gifts: [{ fundId: fund, amountCents: 1500 }] });
		const res = await t.fetch(`/api/v1/batches/${id}/deposit`);
		const buf = Buffer.from(await res.arrayBuffer());
		expect(res.status, buf.toString().slice(0, 400)).toBe(200);
		expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
		expect(await count('audit_log', "action = 'pdf' and entity_id = 'deposit_report'")).toBeGreaterThan(0);
		void base;
	});
});
