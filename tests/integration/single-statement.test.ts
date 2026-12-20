/** G3: a statement for one giver, any time. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readdir, readFile, rm } from 'node:fs/promises';
import { as } from '../helpers/session';
import { maxAuditId, auditSince, q } from '../helpers/db';
import { makeHousehold, makePerson } from '../helpers/fixtures';

// A year no other test file gives to.
const YEAR = 2017;
let fund: string;
let unit: string;
let other: string;
const env = 'SS' + Date.now().toString().slice(-6);

beforeAll(async () => {
	const t = await as('treasurer');
	fund = (await t.post('/api/v1/funds', { name: 'Single statement tithes ' + Date.now() })).body.id;
	const h = await makeHousehold('Loan');
	await makePerson({ householdId: h.id, householdRole: 'head', email: 'single-statement@example.org' });
	unit = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: 'Loan application family', envelopeNumber: env, startDate: `${YEAR}-01-01` })).body.id;
	const h2 = await makeHousehold('Other');
	other = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h2.id, name: 'Other single family' })).body.id;
	for (const [d, c] of [[`${YEAR}-01-08`, 10000], [`${YEAR}-03-12`, 20000], [`${YEAR}-06-30`, 30000], [`${YEAR}-07-01`, 40000], [`${YEAR}-12-31`, 50000]] as const) {
		await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, $3, $4, 'check', 'import:csv')`, [unit, fund, d, c]);
	}
	await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, '${YEAR}-05-05', 7777, 'cash', 'import:csv')`, [other, fund]);
	await t.post('/api/v1/gifts', { givingUnitId: unit, giftDate: `${YEAR}-04-02`, checkNumber: '301', gifts: [{ fundId: fund, amountCents: 1500 }] });
	// A pending gift in an open offering.
	const b = (await t.post('/api/v1/batches', { batchDate: `${YEAR}-06-04`, label: 'Still open', expectedCashCents: 0, expectedCheckCents: 0 })).body.id;
	await t.post(`/api/v1/batches/${b}/entries`, { envelopeNumber: env, method: 'other', gifts: [{ fundId: fund, amountCents: 6000 }] });
});

afterAll(async () => {
	await (await as('administrator')).patch('/api/v1/settings/email', { host: '', from: '' });
});

describe('a statement for one giver', () => {
	it('matches the year-end run for the same year', async () => {
		const t = await as('treasurer');
		const run = (await t.post('/api/v1/statement-runs', { year: YEAR })).body.id;
		const [yearEnd] = await q(`select data from statement where run_id = $1 and giving_unit_id = $2`, [run, unit]);
		const mark = await maxAuditId();
		const r = await t.post(`/api/v1/giving-units/${unit}/statements`, { year: YEAR });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		expect(r.body.title).toBe('Contribution statement');
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'create', entity: 'statement_run' });
		const single = (await t.get(`/api/v1/statements/${r.body.statementId}`)).body;
		expect(single.data.gifts).toEqual(yearEnd.data.gifts);
		expect(single.data.totalCents).toBe(yearEnd.data.totalCents);
		expect(single.data.deductibleCents).toBe(yearEnd.data.deductibleCents);
		expect(single.data.totalCents).toBe(151500);
		// A run of one is in the unit's history, not in the list of year-end runs.
		expect((await t.get(`/api/v1/giving-units/${unit}/statements`)).body.find((s: any) => s.id === r.body.statementId)).toMatchObject({ single: true });
		expect((await t.get('/api/v1/statement-runs')).body.map((x: any) => x.id)).not.toContain(single.runId);
	});

	it('includes exactly the gifts in a custom range, titles it by the range, and counts pending gifts left out', async () => {
		const t = await as('treasurer');
		const check = (await t.get(`/api/v1/giving-units/${unit}/statement/check?from=${YEAR}-03-12&to=${YEAR}-06-30`)).body;
		expect(check).toMatchObject({ title: `Contribution statement for March 12, ${YEAR} to June 30, ${YEAR}`, gifts: 3, totalCents: 51500, pendingGifts: 1, pendingCents: 6000, email: 'single-statement@example.org' });
		const r = (await t.post(`/api/v1/giving-units/${unit}/statements`, { from: `${YEAR}-03-12`, to: `${YEAR}-06-30` })).body;
		expect(r.title).toMatch(/^Contribution statement for /);
		const s = (await t.get(`/api/v1/statements/${r.statementId}`)).body;
		expect(s.data.gifts.map((g: any) => g.date)).toEqual([`${YEAR}-03-12`, `${YEAR}-04-02`, `${YEAR}-06-30`]);
		expect(s.data.gifts.some((g: any) => g.amountCents === 6000)).toBe(false);
		expect(s.title).toBe(r.title);
		expect((await t.post(`/api/v1/giving-units/${unit}/statements`, { from: `${YEAR}-07-02`, to: `${YEAR}-07-01` })).status).toBe(400);
		expect((await t.post(`/api/v1/giving-units/${unit}/statements`, { from: '2001-01-01', to: '2001-01-31' })).status).toBe(409);
		const prev = await (await as('pastor')).fetch(`/api/v1/giving-units/${unit}/statement?from=${YEAR}-03-12&to=${YEAR}-06-30`);
		expect(prev.status).toBe(200);
	});

	it('reprints the identical PDF', async () => {
		const t = await as('treasurer');
		const r = (await t.post(`/api/v1/giving-units/${unit}/statements`, { year: YEAR })).body;
		const a = Buffer.from(await (await t.fetch(`/api/v1/statements/${r.statementId}/pdf`)).arrayBuffer());
		await new Promise((res) => setTimeout(res, 1100));
		const b = Buffer.from(await (await (await as('pastor')).fetch(`/api/v1/statements/${r.statementId}/pdf`)).arrayBuffer());
		expect(a.subarray(0, 5).toString()).toBe('%PDF-');
		expect(a.equals(b)).toBe(true);
	});

	it('emails it when there is an address and email is set up, with an audit row', async () => {
		const t = await as('treasurer');
		const r = (await t.post(`/api/v1/giving-units/${unit}/statements`, { from: `${YEAR}-01-01`, to: `${YEAR}-03-31` })).body;
		expect((await t.post(`/api/v1/statements/${r.statementId}/email`)).status).toBe(409);
		await (await as('administrator')).patch('/api/v1/settings/email', { host: 'smtp.single.test', from: 'office@example.org' });
		await rm(process.env.MAIL_CAPTURE_DIR ?? '/tmp/ms-mail', { recursive: true, force: true });
		expect((await (await as('pastor')).post(`/api/v1/statements/${r.statementId}/email`)).status).toBe(403);
		const mark = await maxAuditId();
		const sent = await t.post(`/api/v1/statements/${r.statementId}/email`);
		expect(sent.status, JSON.stringify(sent.body)).toBe(200);
		expect(sent.body.to).toBe('single-statement@example.org');
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'email', entity: 'statement', entity_id: r.statementId });
		const files = await readdir(process.env.MAIL_CAPTURE_DIR ?? '/tmp/ms-mail');
		const msg = JSON.parse(await readFile(`${process.env.MAIL_CAPTURE_DIR ?? '/tmp/ms-mail'}/${files[0]}`, 'utf8'));
		expect(msg.to).toBe('single-statement@example.org');
		expect(msg.attachments[0].pdf).toBe(true);
		// No address on file: download or print instead.
		const o = (await t.post(`/api/v1/giving-units/${other}/statements`, { year: YEAR })).body;
		expect((await t.post(`/api/v1/statements/${o.statementId}/email`)).body.error).toMatch(/no email address/);
	});

	it('keeps all of it from roles without giving.view', async () => {
		const st = (await (await as('treasurer')).get(`/api/v1/giving-units/${unit}/statements`)).body[0].id;
		for (const role of ['clerk', 'counter', 'deacon', 'administrator', 'visitation'] as const) {
			const c = await as(role);
			expect((await c.get(`/api/v1/giving-units/${unit}/statement/check?year=${YEAR}`)).status, role).toBe(403);
			expect((await c.fetch(`/api/v1/giving-units/${unit}/statement?year=${YEAR}`)).status, role).toBe(403);
			expect((await c.post(`/api/v1/giving-units/${unit}/statements`, { year: YEAR })).status, role).toBe(403);
			expect((await c.get(`/api/v1/statements/${st}`)).status, role).toBe(403);
			expect((await c.fetch(`/api/v1/statements/${st}/pdf`)).status, role).toBe(403);
			expect((await c.post(`/api/v1/statements/${st}/email`)).status, role).toBe(403);
		}
		expect((await (await as('pastor')).post(`/api/v1/giving-units/${unit}/statements`, { year: YEAR })).status).toBe(403);
	});
});
