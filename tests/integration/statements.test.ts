/** Phase 2, P3: year-end statements (IRC 170(f)(8)), the January 31 target, email, reprint as issued. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readdir, readFile, rm } from 'node:fs/promises';
import { as } from '../helpers/session';
import { maxAuditId, auditSince, q } from '../helpers/db';
import { makeHousehold, makePerson } from '../helpers/fixtures';

// A year no other test file gives to, so this file controls every gift in it.
const YEAR = 2019;
let tithe: string;
let building: string;
let benevolence: string;
let unitA: string;
let unitB: string;
const env = 'ST' + Date.now().toString().slice(-6);
const MAIL = process.env.MAIL_CAPTURE_DIR ?? '/tmp/ms-mail';

beforeAll(async () => {
	const t = await as('treasurer');
	tithe = (await t.post('/api/v1/funds', { name: 'Statement tithes ' + Date.now() })).body.id;
	building = (await t.post('/api/v1/funds', { name: 'Statement building ' + Date.now() })).body.id;
	benevolence = (await t.post('/api/v1/funds', { name: 'Gift for a family ' + Date.now(), deductible: false })).body.id;
	const ha = await makeHousehold('Statement', { address1: '12 Sample Lane', city: 'Sampletown', state: 'IN', postalCode: '47701' });
	await makePerson({ householdId: ha.id, householdRole: 'head', email: 'statement-head@example.org' });
	unitA = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: ha.id, name: 'Statement family', envelopeNumber: env, startDate: `${YEAR}-01-01` })).body.id;
	const hb = await makeHousehold('Paper');
	await makePerson({ householdId: hb.id, householdRole: 'head' });
	unitB = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: hb.id, name: 'Paper family' })).body.id;

	const gift = (unit: string, fund: string, date: string, cents: number, extra = '') =>
		q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, check_number, source${extra ? ', benefit_description, benefit_value_cents' : ''})
			values ($1, $2, $3, $4, 'check', '101', 'import:csv'${extra ? ", $5, 4000" : ''})`, extra ? [unit, fund, date, cents, extra] : [unit, fund, date, cents]);
	await gift(unitA, tithe, `${YEAR}-02-03`, 25000);
	await gift(unitA, building, `${YEAR}-05-05`, 5000);
	await gift(unitA, benevolence, `${YEAR}-06-02`, 7000);
	await gift(unitA, tithe, `${YEAR}-04-07`, 10000, 'Two banquet dinners');
	await gift(unitA, tithe, `${YEAR}-11-03`, 30000);
	await t.post(`/api/v1/giving-units/${unitA}/noncash`, { giftDate: `${YEAR}-08-04`, fundId: building, description: 'Riding mower, used', estimate: '500_5000' });
	await gift(unitB, tithe, `${YEAR}-03-03`, 12000);
	// A gift in an open offering is not on statements until the offering is closed.
	const c = await as('counter');
	const b = (await c.post('/api/v1/batches', { batchDate: `${YEAR}-12-29`, label: 'Open at year end', expectedCashCents: 0, expectedCheckCents: 0 })).body.id;
	await c.post(`/api/v1/batches/${b}/entries`, { envelopeNumber: env, method: 'other', gifts: [{ fundId: tithe, amountCents: 99900 }] });
});

afterAll(async () => {
	await (await as('administrator')).patch('/api/v1/settings/email', { host: '', from: '' });
});

describe('year-end statements', () => {
	it('shows the January 31 target and warns about open offerings', async () => {
		const o = (await (await as('treasurer')).get(`/api/v1/statement-runs`)).status;
		expect(o).toBe(200);
		const page = await (await as('pastor')).fetch(`/giving/statements?year=${YEAR}`);
		const html = await page.text();
		expect(html).toContain(`Mail ${YEAR} statements by`);
		expect(html).toContain(`Jan 31, ${YEAR + 1}`);
		expect(html).toMatch(/days past/);
		expect(html).toMatch(/Open offerings dated 2019/);
	});

	it('lists every deductible gift and no non-deductible ones, describes noncash gifts without a value, and shows goods or services', async () => {
		const t = await as('treasurer');
		const mark = await maxAuditId();
		const r = await t.post('/api/v1/statement-runs', { year: YEAR });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		expect(r.body.openOfferings).toBe(1);
		const rows = await auditSince(mark);
		expect(rows.filter((x) => x.entity === 'statement_run')).toHaveLength(1);
		expect(rows[0].after).toMatchObject({ year: YEAR, statements: 2, periodStart: `${YEAR}-01-01`, periodEnd: `${YEAR}-12-31` });

		const run = (await t.get(`/api/v1/statement-runs/${r.body.id}`)).body;
		expect(run.statements.map((s: any) => s.name)).toEqual(['Paper family', 'Statement family']);
		const [stmt] = await q(`select data from statement where run_id = $1 and giving_unit_id = $2`, [r.body.id, unitA]);
		const d = stmt.data;
		expect(d.address).toEqual(['12 Sample Lane', 'Sampletown, IN 47701']);
		expect(d.envelope).toBe(env);
		expect(d.gifts.map((g: any) => [g.date, g.amountCents])).toEqual([[`${YEAR}-02-03`, 25000], [`${YEAR}-05-05`, 5000], [`${YEAR}-11-03`, 30000]]);
		expect(JSON.stringify(d)).not.toContain('Gift for a family');
		expect(d.noncash).toEqual([expect.objectContaining({ description: 'Riding mower, used', date: `${YEAR}-08-04` })]);
		expect(d.noncash[0].amountCents).toBeUndefined();
		expect(d.benefits).toEqual([expect.objectContaining({ description: 'Two banquet dinners', amountCents: 10000, valueCents: 4000, deductibleCents: 6000 })]);
		expect(d.totalCents).toBe(70000);
		expect(d.deductibleCents).toBe(66000);
		// The open offering's gift is not there.
		expect(d.gifts.some((g: any) => g.amountCents === 99900)).toBe(false);

		const pdf = await t.fetch(`/api/v1/statement-runs/${r.body.id}/pdf`);
		const buf = Buffer.from(await pdf.arrayBuffer());
		expect(pdf.status, buf.toString().slice(0, 300)).toBe(200);
		expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
	});

	it('uses the church wording, and keeps each statement exactly as issued', async () => {
		const t = await as('treasurer');
		expect((await t.patch('/api/v1/settings/statements', { acknowledgment: 'Too short' })).status).toBe(400);
		const s1 = await t.patch('/api/v1/settings/statements', { acknowledgment: 'No goods or services were provided in exchange for these gifts other than intangible religious benefits.', signerName: 'Sample Treasurer' });
		expect(s1.status).toBe(200);
		const first = (await t.post('/api/v1/statement-runs', { year: YEAR })).body.id;
		const [run1] = await q(`select settings from statement_run where id = $1`, [first]);
		expect(run1.settings.acknowledgment).toMatch(/exchange for these gifts/);
		expect(run1.settings.signerName).toBe('Sample Treasurer');
		const [stmt] = await q(`select id, data from statement where run_id = $1 and giving_unit_id = $2`, [first, unitA]);

		// A later correction and a wording change do not change the issued statement.
		await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, '${YEAR}-12-01', 500, 'cash', 'import:csv')`, [unitA, tithe]);
		await t.patch('/api/v1/settings/statements', { signerName: 'Another Treasurer' });
		const [again] = await q(`select data from statement where id = $1`, [stmt.id]);
		expect(again.data).toEqual(stmt.data);
		const one = await t.fetch(`/api/v1/statements/${stmt.id}/pdf`);
		expect(one.status).toBe(200);
		expect(Buffer.from(await one.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
		const listed = (await t.get(`/api/v1/giving-units/${unitA}/statements`)).body;
		expect(listed.map((s: any) => s.id)).toContain(stmt.id);
		// The preview uses the gifts as they stand now.
		const prev = await (await as('pastor')).fetch(`/api/v1/giving-units/${unitA}/statement?year=${YEAR}`);
		expect(prev.status).toBe(200);
		await t.patch('/api/v1/settings/statements', { acknowledgment: 'No goods or services were provided in exchange for these contributions other than intangible religious benefits.' });
	});

	it('runs a quarterly statement as year to date', async () => {
		const t = await as('treasurer');
		const r = (await t.post('/api/v1/statement-runs', { year: YEAR, period: 'q1' })).body;
		expect(r).toMatchObject({ periodStart: `${YEAR}-01-01`, periodEnd: `${YEAR}-03-31` });
		const [stmt] = await q(`select data from statement where run_id = $1 and giving_unit_id = $2`, [r.id, unitA]);
		expect(stmt.data.gifts.map((g: any) => g.date)).toEqual([`${YEAR}-02-03`]);
		expect(stmt.data.periodText).toBe('January 1, 2019 to March 31, 2019');
		const [run] = await q(`select settings from statement_run where id = $1`, [r.id]);
		expect(run.settings.title).toBe('Contribution statement for January 1, 2019 to March 31, 2019');
		expect((await t.post('/api/v1/statement-runs', { year: 2001 })).status).toBe(409);
	});

	it('emails each unit with an address and lists the rest for printing', async () => {
		const t = await as('treasurer');
		const run = (await t.post('/api/v1/statement-runs', { year: YEAR })).body.id;
		const noMail = await t.post(`/api/v1/statement-runs/${run}/email`);
		expect(noMail.status).toBe(409);
		expect(noMail.body.error).toMatch(/Set up email first/);
		await (await as('administrator')).patch('/api/v1/settings/email', { host: 'smtp.statements.test', from: 'office@example.org' });
		await rm(MAIL, { recursive: true, force: true });
		expect((await (await as('pastor')).post(`/api/v1/statement-runs/${run}/email`)).status).toBe(403);
		const r = await t.post(`/api/v1/statement-runs/${run}/email`);
		expect(r.status, JSON.stringify(r.body)).toBe(202);
		expect(r.body.queued).toBe(1);
		let detail: any;
		for (let i = 0; i < 100; i++) {
			detail = (await t.get(`/api/v1/statement-runs/${run}`)).body;
			if (detail.run.emailFinishedAt) break;
			await new Promise((res) => setTimeout(res, 200));
		}
		expect(detail.run).toMatchObject({ emailed: 1, withEmail: 1, failed: 0 });
		expect(detail.statements.find((s: any) => s.name === 'Paper family')).toMatchObject({ email: null, emailedAt: null });
		const files = await readdir(MAIL);
		const sent = await Promise.all(files.map(async (f) => JSON.parse(await readFile(`${MAIL}/${f}`, 'utf8'))));
		const mine = sent.find((m) => m.to === 'statement-head@example.org');
		expect(mine.subject).toMatch(/giving statement for 2019/);
		expect(mine.attachments).toEqual([expect.objectContaining({ pdf: true })]);
		expect(mine.attachments[0].filename).toMatch(/^statement-2019-statement-family\.pdf$/);
		// Nothing left to send.
		expect((await t.post(`/api/v1/statement-runs/${run}/email`)).status).toBe(409);
	});

	it('keeps statements to giving roles', async () => {
		const t = await as('treasurer');
		const run = (await t.get('/api/v1/statement-runs')).body[0].id;
		for (const role of ['clerk', 'counter', 'deacon', 'administrator', 'visitation'] as const) {
			const c = await as(role);
			expect((await c.get('/api/v1/statement-runs')).status, role).toBe(403);
			expect((await c.get(`/api/v1/statement-runs/${run}`)).status, role).toBe(403);
			expect((await c.fetch(`/api/v1/statement-runs/${run}/pdf`)).status, role).toBe(403);
		}
		expect((await (await as('pastor')).post('/api/v1/statement-runs', { year: YEAR })).status).toBe(403);
		expect((await (await as('pastor')).get(`/api/v1/statement-runs/${run}`)).status).toBe(200);
	});
});
