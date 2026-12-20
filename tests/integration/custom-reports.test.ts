/**
 * Custom reports (reports.md part 2): saved, shared with roles, and run fresh for whoever opens them.
 * Columns are checked for the person running the report every time (a deacon loses the giving columns
 * of a report the pastor shared, with a note); a subject the person can't see is 403; giving runs and
 * every export are audited; only whitelisted fields are accepted.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { as } from '../helpers/session';
import { auditSince, maxAuditId, q } from '../helpers/db';
import { fake, makeHousehold, makePerson } from '../helpers/fixtures';

const surname = fake('Reportson');
let fundId = '';
let household = '';

beforeAll(async () => {
	const h = await makeHousehold(surname);
	household = h.id;
	// Two members of one household with no birth date, one with.
	for (const [first, birth] of [['Ann', null], ['Bob', null], ['Cal', '1980-04-02']] as const) {
		const p = await makePerson({ firstName: first, lastName: surname, householdId: h.id, birthDate: birth });
		await (await as('clerk')).post(`/api/v1/people/${p.id}/membership-events`, { type: 'received_letter', eventDate: '2020-01-05' });
	}
	const [f] = await q(`insert into fund (name, sort_order) values ($1, 99) returning id`, [fake('Report fund')]);
	fundId = f.id;
	const [u] = await q(`insert into giving_unit (kind, household_id, name) values ('household', $1, $2) returning id`, [h.id, `Ann and Bob ${surname}`]);
	await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, current_date, 12500, 'check', 'test'), ($1, $2, current_date, 2500, 'cash', 'test')`, [u.id, fundId]);
});

const peopleReport = (extra: Record<string, unknown> = {}) => ({
	name: `No birthdays ${surname}`,
	subject: 'people',
	filters: { status: 'members', missing: ['birthDate'], q: surname },
	columns: ['name', 'household', 'envelope', 'birthDate'],
	groupBy: 'household',
	sharedRoles: ['deacon'],
	...extra
});

describe('custom reports', () => {
	it('runs a shared report for a deacon without its giving columns, saying why', async () => {
		const pastor = await as('pastor');
		const made = await pastor.post('/api/v1/reports/custom', peopleReport());
		expect(made.status, JSON.stringify(made.body)).toBe(201);
		const own = (await pastor.get(`/api/v1/reports/custom/${made.body.id}/run`)).body;
		expect(own.columns.map((c: any) => c.key)).toEqual(['name', 'household', 'envelope', 'birthDate']);
		expect(own.rows.map((r: any) => r.name).sort()).toEqual([`Ann ${surname}`, `Bob ${surname}`]);
		expect(own.groups).toHaveLength(1);
		expect(own.groups[0].label).toBe(`${surname} household`);

		const deacon = await as('deacon');
		const list = (await deacon.get('/api/v1/reports/custom')).body;
		expect(list.shared.map((r: any) => r.id)).toContain(made.body.id);
		const run = await deacon.get(`/api/v1/reports/custom/${made.body.id}/run`);
		expect(run.status).toBe(200);
		expect(run.body.columns.map((c: any) => c.key)).toEqual(['name', 'household', 'birthDate']);
		expect(run.body.hidden.reason).toBe("1 column is hidden because you can't see giving.");
		expect(JSON.stringify(run.body.rows)).not.toContain('envelope');
		const csv = await deacon.fetch(`/api/v1/reports/custom/${made.body.id}/run?format=csv`);
		expect((await csv.text()).split('\r\n')[0]).toBe('"Name","Household","Birth date"');
		// Shared is not owned: the deacon can't change or delete it, and others can't see it at all.
		expect((await deacon.patch(`/api/v1/reports/custom/${made.body.id}`, peopleReport({ name: 'Mine now' }))).status).toBe(404);
		expect((await deacon.del(`/api/v1/reports/custom/${made.body.id}`)).status).toBe(404);
		expect((await (await as('clerk')).get(`/api/v1/reports/custom/${made.body.id}/run`)).status).toBe(404);
	});

	it('refuses a subject the person cannot see (403), even when shared with them, and hides it from their list', async () => {
		const clerk = await as('clerk');
		expect((await clerk.post('/api/v1/reports/custom', { name: 'Gifts', subject: 'gifts', filters: {}, columns: ['giftDate', 'amount'] })).status).toBe(403);
		const pastor = await as('pastor');
		const gifts = (await pastor.post('/api/v1/reports/custom', { name: `Gifts ${surname}`, subject: 'gifts', filters: { fundId }, columns: ['giver', 'amount'], sharedRoles: ['clerk'] })).body;
		expect((await clerk.get(`/api/v1/reports/custom/${gifts.id}/run`)).status).toBe(403);
		expect((await clerk.get('/api/v1/reports/custom')).body.shared.map((r: any) => r.id)).not.toContain(gifts.id);
		// A teacher can't open custom reports at all.
		expect((await (await as('teacher')).get('/api/v1/reports/custom')).status).toBe(403);
		expect((await (await as('teacher')).get(`/api/v1/reports/custom/${gifts.id}/run`)).status).toBe(403);
	});

	it('audits running a giving report and every export', async () => {
		const pastor = await as('pastor');
		const r = (await pastor.post('/api/v1/reports/custom', { name: `Gifts by fund ${surname}`, subject: 'gifts', filters: { fundId, date: { field: 'giftDate', preset: 'this_year' } }, columns: ['fund', 'count', 'amount'], groupBy: 'fund' })).body;
		const mark = await maxAuditId();
		const run = (await pastor.get(`/api/v1/reports/custom/${r.id}/run`)).body;
		expect(run.totals).toEqual({ count: 2, amount: 15000 });
		expect(run.range.from.slice(5)).toBe('01-01');
		const pdf = await pastor.fetch(`/api/v1/reports/custom/${r.id}/run?format=pdf`);
		expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
		const rows = (await auditSince(mark)).filter((a) => a.entity_id === r.id);
		expect(rows.map((a) => [a.action, a.entity])).toEqual([
			['open', 'report:giving'],
			['pdf', 'report:giving']
		]);
		expect(rows[0].meta).toMatchObject({ output: 'screen', rows: 2 });
		// A people report without giving columns: running is not audited, exporting is.
		const people = (await pastor.post('/api/v1/reports/custom', peopleReport({ columns: ['name', 'birthDate'], sharedRoles: [] }))).body;
		const mark2 = await maxAuditId();
		await pastor.get(`/api/v1/reports/custom/${people.id}/run`);
		await pastor.fetch(`/api/v1/reports/custom/${people.id}/run?format=csv`);
		const labels = await pastor.fetch(`/api/v1/reports/custom/${people.id}/run?format=labels`);
		expect(Buffer.from(await labels.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
		expect((await auditSince(mark2)).filter((a) => a.entity_id === people.id).map((a) => [a.action, a.entity, a.meta.output])).toEqual([
			['export', 'report', 'csv'],
			['export', 'report', 'labels']
		]);
	});

	it('accepts only whitelisted fields and filters', async () => {
		const pastor = await as('pastor');
		for (const body of [
			{ name: 'x', subject: 'people', filters: {}, columns: ['name', 'p.ssn'] },
			{ name: 'x', subject: 'people', filters: {}, columns: ['name; drop table person'] },
			{ name: 'x', subject: 'people', filters: { where: '1=1' }, columns: ['name'] },
			{ name: 'x', subject: 'people', filters: {}, columns: ['name'], groupBy: 'id' },
			{ name: 'x', subject: 'pastoral', filters: {}, columns: ['body'] },
			{ name: 'x', subject: 'people', filters: {}, columns: ['name'], sharedRoles: ['no_such_role'] }
		]) {
			const r = await pastor.post('/api/v1/reports/custom', body);
			expect(r.status, JSON.stringify(body)).toBe(400);
		}
	});

	it('previews the first 50 rows with the full count, and keeps changes and deletes to the owner', async () => {
		const pastor = await as('pastor');
		const p = await pastor.post('/api/v1/reports/custom/preview', { subject: 'people', filters: {}, columns: ['name', 'count'] });
		expect(p.status).toBe(200);
		expect(p.body.rows.length).toBeLessThanOrEqual(50);
		expect(p.body.totalRows).toBeGreaterThan(p.body.rows.length - 1);
		const hh = await pastor.post('/api/v1/reports/custom/preview', { subject: 'households', filters: { q: surname }, columns: ['name', 'familyName', 'members'] });
		expect(hh.body.rows).toEqual([expect.objectContaining({ name: `${surname} household`, familyName: `The ${surname} Family`, members: 3 })]);
		const r = (await pastor.post('/api/v1/reports/custom', peopleReport({ sharedRoles: [] }))).body;
		expect((await pastor.patch(`/api/v1/reports/custom/${r.id}`, peopleReport({ name: 'Renamed', sharedRoles: [] }))).status).toBe(200);
		expect((await pastor.del(`/api/v1/reports/custom/${r.id}`)).status).toBe(200);
		expect((await pastor.get(`/api/v1/reports/custom/${r.id}/run`)).status).toBe(404);
		expect(household).toBeTruthy();
	});
});
