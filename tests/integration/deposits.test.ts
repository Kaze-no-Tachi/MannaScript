/** Bank deposits: building, one deposit per item, locking, the difference after a void, and who may do what. */
import { describe, it, expect, beforeAll } from 'vitest';
import { inflateRawSync } from 'node:zlib';
import { as, userOf } from '../helpers/session';
import { makeHousehold, makePerson } from '../helpers/fixtures';
import { q } from '../helpers/db';

/** One file out of a zip, read through the central directory (archiver streams sizes after the data). */
function unzipFile(buf: Buffer, name: string): string | null {
	const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
	let p = buf.readUInt32LE(eocd + 16);
	for (let n = buf.readUInt16LE(eocd + 10); n > 0; n--) {
		const method = buf.readUInt16LE(p + 10);
		const size = buf.readUInt32LE(p + 20);
		const nameLen = buf.readUInt16LE(p + 28);
		const extraLen = buf.readUInt16LE(p + 30);
		const commentLen = buf.readUInt16LE(p + 32);
		const local = buf.readUInt32LE(p + 42);
		if (buf.subarray(p + 46, p + 46 + nameLen).toString() === name) {
			const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
			const data = buf.subarray(start, start + size);
			return (method === 8 ? inflateRawSync(data) : data).toString();
		}
		p += 46 + nameLen + extraLen + commentLen;
	}
	return null;
}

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

	it('keeps deposit totals, the deposit settings and deposit slips out of the audit log for anyone without giving access', async () => {
		const t = await as('treasurer');
		expect((await t.patch('/api/v1/settings/deposits', { accounts: ['General checking', 'Building fund savings'] })).status).toBe(200);
		const b = await closedOffering(6100, 0);
		const d = (await t.post('/api/v1/deposits', { depositDate: '2026-12-18', accountName: 'General checking' })).body.id;
		expect((await t.put(`/api/v1/deposits/${d}/items`, { add: { offerings: [b] } })).status).toBe(200);
		expect((await t.post(`/api/v1/deposits/${d}/deposited`, { depositDate: '2026-12-18' })).status).toBe(200);
		// A printed slip writes this row (pdf.ts); written here so the test does not need Typst.
		await q(`insert into audit_log (user_id, user_name, action, entity, entity_id, meta) values ($1, 'Treasurer', 'pdf', 'pdf', 'deposit_slip', $2)`, [userOf('treasurer').id, { depositId: d }]);
		// The rows exist, with the totals in them.
		const written = await q(`select entity, entity_id, after from audit_log where (entity = 'deposit' and entity_id = $1) or (entity = 'setting' and entity_id = 'deposits') or (entity = 'pdf' and entity_id = 'deposit_slip')`, [d]);
		expect(written.some((r) => r.entity === 'deposit' && r.after?.totalCents === 6100)).toBe(true);
		expect(written.some((r) => r.entity === 'setting')).toBe(true);
		expect(written.some((r) => r.entity === 'pdf')).toBe(true);

		// The administrator reads the audit log (audit.view) but holds no giving permission.
		const admin = await as('administrator');
		const isGiving = (r: { entity: string; entityId?: string | null; entity_id?: string | null }) => {
			const id = r.entityId ?? r.entity_id ?? '';
			return r.entity === 'deposit' || (r.entity === 'setting' && ['deposits', 'giving', 'statements'].includes(id)) || (r.entity === 'pdf' && ['deposit_slip', 'deposit_report', 'benefit_receipt', 'statement', 'statements', 'statement_preview'].includes(id));
		};
		const page = await admin.get('/api/v1/audit?limit=500');
		expect(page.status).toBe(200);
		expect(page.body.length).toBeGreaterThan(0);
		expect(page.body.filter(isGiving)).toEqual([]);
		for (const entity of ['deposit', 'setting', 'pdf']) {
			const rows = (await admin.get(`/api/v1/audit?entity=${entity}&limit=500`)).body;
			expect(rows.filter(isGiving), entity).toEqual([]);
		}
		expect((await admin.get(`/api/v1/audit?entity=deposit&entityId=${d}`)).body).toEqual([]);
		// The settings page shows the rest of the log, without the totals.
		const html = await (await admin.fetch('/settings/audit?entity=deposit')).text();
		expect(html).not.toContain('6100');

		// Nor in the full export's audit_log.csv.
		const zip = await admin.fetch('/api/v1/export');
		expect(zip.status).toBe(200);
		const csv = unzipFile(Buffer.from(await zip.arrayBuffer()), 'audit_log.csv');
		expect(csv).not.toBeNull();
		expect(csv).not.toContain(d);
		expect(csv).not.toMatch(/,deposit,|,deposit_slip,|,deposits,/);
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
