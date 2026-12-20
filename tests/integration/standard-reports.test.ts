/**
 * The standard reports (reports.md part 1): each one opens for the roles whose data it shows and is
 * refused (403) to everyone else, by JSON, CSV and PDF alike; giving reports never reach a role without
 * giving.view; giving runs are audited; the visitor funnel counts and links; Missing information links
 * each gap to the Edit page; Givers to check on keeps to its window.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { as, ROLES } from '../helpers/session';
import { auditSince, maxAuditId, one, q } from '../helpers/db';
import { addEvent, fake, makePerson } from '../helpers/fixtures';
import { builtinPermissions, type Permission } from '../../src/lib/permissions';

/** Who may open each report, written out here (not read from the code under test). */
const RULE: Record<string, Permission[][]> = {
	roll: [['people.view']],
	'received-dismissed': [['people.view']],
	'salvations-baptisms': [['people.view', 'spiritual.view']],
	'visitor-funnel': [['people.view']],
	'visitation-activity': [['people.view']],
	'sunday-school-classes': [['ss.view']],
	'missing-lately': [['ss.view']],
	'giving-by-fund': [['giving.view']],
	'givers-by-month': [['giving.view']],
	'faith-promise': [['giving.view']],
	'first-time-givers': [['giving.view']],
	'givers-to-check-on': [['giving.view']],
	'missing-information': [['people.view']]
};
const GIVING = ['giving-by-fund', 'givers-by-month', 'faith-promise', 'first-time-givers', 'givers-to-check-on'];
const allowed = (role: (typeof ROLES)[number], id: string) => RULE[id].some((all) => all.every((p) => builtinPermissions(role).includes(p)));
const get = async (role: (typeof ROLES)[number], path: string) => {
	const c = await as(role);
	const res = await c.fetch(path, { headers: { accept: 'application/json' } });
	const text = await res.text();
	return { status: res.status, text, body: res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null, type: res.headers.get('content-type') ?? '' };
};
const custom = (from: string, to: string) => `range=custom&from=${from}&to=${to}`;

describe('who may run each report', () => {
	it('every role gets exactly the reports its permissions allow, as JSON', async () => {
		for (const id of Object.keys(RULE)) {
			for (const role of ROLES) {
				const r = await get(role, `/api/v1/reports/standard/${id}?${custom('2026-01-01', '2026-03-31')}`);
				expect(r.status, `${role} ${id}: ${r.text.slice(0, 200)}`).toBe(allowed(role, id) ? 200 : 403);
				if (r.status === 200) expect(r.body.id).toBe(id);
			}
		}
	});

	it('giving reports are refused to every role without giving.view as CSV and PDF too, and leak nothing', async () => {
		for (const id of GIVING) {
			for (const role of ROLES.filter((x) => !builtinPermissions(x).includes('giving.view'))) {
				for (const format of ['csv', 'pdf']) {
					const r = await get(role, `/api/v1/reports/standard/${id}?format=${format}`);
					expect(r.status, `${role} ${id} ${format}`).toBe(403);
					expect(r.type).not.toMatch(/csv|pdf/);
				}
				const page = await (await as(role)).fetch(`/reports/${id}`, { headers: { accept: 'text/html' } });
				expect(page.status, `${role} page ${id}`).toBe(403);
			}
		}
	});

	it('lists only the reports a role may open on the Reports page', async () => {
		for (const role of ['clerk', 'treasurer', 'superintendent'] as const) {
			const html = await (await (await as(role)).fetch('/reports', { headers: { accept: 'text/html' } })).text();
			for (const id of Object.keys(RULE)) expect(html.includes(`href="/reports/${id}"`), `${role} ${id}`).toBe(allowed(role, id));
		}
		const clerk = await (await (await as('clerk')).fetch('/reports', { headers: { accept: 'text/html' } })).text();
		expect(clerk).not.toContain('Givers to check on');
		expect(clerk).not.toMatch(/id="giving"/);
	});

	it('an unknown report is 404', async () => {
		expect((await get('pastor', '/api/v1/reports/standard/no-such-report')).status).toBe(404);
	});
});

describe('auditing', () => {
	it('records each giving report run and every export, but not a plain run of a people report', async () => {
		let mark = await maxAuditId();
		expect((await get('treasurer', `/api/v1/reports/standard/giving-by-fund?${custom('2026-01-01', '2026-12-31')}`)).status).toBe(200);
		let rows = (await auditSince(mark)).filter((a) => a.entity?.startsWith('report'));
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'open', entity: 'report:giving', entity_id: 'giving-by-fund' });
		expect(rows[0].meta).toMatchObject({ title: 'Giving by fund', output: 'screen', range: { from: '2026-01-01', to: '2026-12-31' } });

		mark = await maxAuditId();
		const csv = await get('treasurer', `/api/v1/reports/standard/givers-to-check-on?format=csv`);
		expect(csv.status).toBe(200);
		expect(csv.type).toContain('text/csv');
		rows = (await auditSince(mark)).filter((a) => a.entity?.startsWith('report'));
		expect(rows.map((a) => [a.action, a.entity])).toEqual([['export', 'report:giving']]);

		mark = await maxAuditId();
		expect((await get('clerk', '/api/v1/reports/standard/roll')).status).toBe(200);
		expect((await auditSince(mark)).filter((a) => a.entity?.startsWith('report'))).toHaveLength(0);
		expect((await get('clerk', '/api/v1/reports/standard/roll?format=csv')).status).toBe(200);
		rows = (await auditSince(mark)).filter((a) => a.entity?.startsWith('report'));
		expect(rows.map((a) => [a.action, a.entity])).toEqual([['export', 'report']]);
	});

	it('a giving run is hidden from audit readers without giving.view', async () => {
		await get('treasurer', '/api/v1/reports/standard/first-time-givers');
		const admin = await (await as('administrator')).fetch('/api/v1/audit?entity=report:giving', { headers: { accept: 'application/json' } });
		const body = admin.status === 200 ? await admin.json() : { rows: [] };
		const items = Array.isArray(body) ? body : (body.rows ?? body.items ?? []);
		expect(items.filter((x: { entity?: string }) => x.entity === 'report:giving')).toEqual([]);
	});

	it('renders the PDF for a role that may see it', async () => {
		const r = await get('pastor', `/api/v1/reports/standard/received-dismissed?format=pdf&${custom('2026-01-01', '2026-06-30')}`);
		expect(r.status).toBe(200);
		expect(r.type).toContain('application/pdf');
	});
});

describe('the visitor funnel', () => {
	const ids: Record<string, string> = {};
	beforeAll(async () => {
		// First visits in 2011, a year no other test uses.
		for (const [k, d] of [['returns', '2011-03-06'], ['saved', '2011-03-13'], ['once', '2011-04-03'], ['joins', '2011-05-01']] as const) {
			ids[k] = (await makePerson({ firstName: 'Funnel', lastName: fake(k), nonMemberStatus: 'visitor', firstVisitDate: d })).id;
		}
		const [g] = await q(`insert into "group" (name, kind, takes_attendance) values ($1, 'class', true) returning id`, [fake('Funnel class')]);
		await q(`insert into group_attendance (group_id, person_id, meeting_date, present) values ($1, $2, '2011-03-20', true), ($1, $3, '2011-03-20', true)`, [g.id, ids.returns, ids.saved]);
		await q(`insert into spiritual_record (person_id, type, event_date) values ($1, 'salvation', '2011-04-10')`, [ids.saved]);
		expect((await addEvent(ids.joins, 'received_statement', '2011-08-07')).status).toBe(201);
	});

	it('counts first visits, coming back, saved and joined, with medians and links to each list', async () => {
		const r = await get('clerk', `/api/v1/reports/standard/visitor-funnel?${custom('2011-01-01', '2011-12-31')}`);
		expect(r.status).toBe(200);
		const by = Object.fromEntries(r.body.rows.map((x: any) => [x.step, x]));
		expect(by['First visit'].count).toBe(4);
		// Came back: two by class attendance; the one who joined is a member now (no date to measure).
		expect(by['Came back'].count).toBe(3);
		expect(by['Came back'].fromFirst).toBe(11);
		expect(by['Saved'].count).toBe(1);
		expect(by['Saved'].fromFirst).toBe(28);
		expect(by['Saved'].fromPrevious).toBe(21);
		expect(by['Baptized'].count).toBe(0);
		expect(by['Joined the church'].count).toBe(1);
		expect(by['Joined the church'].fromFirst).toBe(98);
		expect(by['Saved'].href).toBe('/reports/visitor-funnel/saved?range=custom&from=2011-01-01&to=2011-12-31');
		const list = await (await (await as('clerk')).fetch(by['Came back'].href, { headers: { accept: 'text/html' } })).text();
		for (const k of ['returns', 'saved', 'joins']) expect(list).toContain(`/members/${ids[k]}`);
		expect(list).not.toContain(`/members/${ids.once}`);
	});

	it('leaves out saved and baptized for a role without spiritual records, and refuses their lists', async () => {
		const r = await get('treasurer', `/api/v1/reports/standard/visitor-funnel?${custom('2011-01-01', '2011-12-31')}`);
		expect(r.status).toBe(200);
		expect(r.body.rows.map((x: any) => x.step)).toEqual(['First visit', 'Came back', 'Joined the church']);
		expect(r.body.hidden.reason).toMatch(/salvation and baptism/);
		const c = await as('treasurer');
		expect((await c.fetch('/reports/visitor-funnel/saved?range=custom&from=2011-01-01&to=2011-12-31', { headers: { accept: 'text/html' } })).status).toBe(403);
		expect((await c.fetch('/reports/visitor-funnel/joined?range=custom&from=2011-01-01&to=2011-12-31', { headers: { accept: 'text/html' } })).status).toBe(200);
		expect((await c.fetch('/reports/visitor-funnel/nonsense', { headers: { accept: 'text/html' } })).status).toBe(404);
	});
});

describe('the church book reports', () => {
	it('keeps this range and the year before apart even when they share a month', async () => {
		const a = (await makePerson({ firstName: 'Growth' })).id;
		const b = (await makePerson({ firstName: 'Growth' })).id;
		// Last 12 months ending 2012-06-15 runs from 2011-06-16; the year before ends 2011-06-15.
		expect((await addEvent(a, 'received_letter', '2011-06-20', { church: 'Example Baptist Church' })).status).toBe(201);
		expect((await addEvent(b, 'received_statement', '2011-06-10')).status).toBe(201);
		const r = await get('clerk', `/api/v1/reports/standard/received-dismissed?${custom('2011-06-16', '2012-06-15')}`);
		const june = r.body.rows.find((x: any) => x.month === '2011-06');
		expect(june.received_letter).toBeGreaterThanOrEqual(1);
		expect(june.received_statement).toBe(0);
		expect(r.body.charts[0].series[1].values[0]).toBeGreaterThanOrEqual(0);
	});

	it('the roll lists members as of the end of the range', async () => {
		const m = await makePerson({ firstName: 'Rolled' });
		expect((await addEvent(m.id, 'received_statement', '2013-02-03')).status).toBe(201);
		const before = await get('deacon', `/api/v1/reports/standard/roll?${custom('2013-01-01', '2013-01-31')}`);
		const after = await get('deacon', `/api/v1/reports/standard/roll?${custom('2013-01-01', '2013-12-31')}`);
		expect(before.body.rows.some((x: any) => x.href === `/members/${m.id}`)).toBe(false);
		expect(after.body.rows.some((x: any) => x.href === `/members/${m.id}`)).toBe(true);
	});
});

describe('missing information', () => {
	it('links each gap to the Edit page for those who can edit, and the person page for the others', async () => {
		const p = await makePerson({ firstName: 'Gappy', email: `${fake('gap').toLowerCase().replace(/[^a-z]/g, '')}@example.org` });
		await q(`update person set non_member_status = 'attender', birth_date = null, mobile_phone = null where id = $1`, [p.id]);
		const clerk = await get('clerk', '/api/v1/reports/standard/missing-information');
		const row = clerk.body.rows.find((x: any) => x.href === `/members/${p.id}`);
		expect(row).toMatchObject({ birth: 'Missing', birthHref: `/members/${p.id}/edit`, email: '', emailHref: null, baptism: '' });
		const deacon = await get('deacon', '/api/v1/reports/standard/missing-information');
		expect(deacon.body.rows.find((x: any) => x.href === `/members/${p.id}`).birthHref).toBe(`/members/${p.id}`);
		// Without spiritual.view the baptism column is not there at all.
		const t = await get('treasurer', '/api/v1/reports/standard/missing-information');
		expect(t.body.columns.map((c: any) => c.key)).not.toContain('baptism');
		expect(t.body.rows.find((x: any) => x.href === `/members/${p.id}`)).not.toHaveProperty('baptism');
	});
});

describe('givers to check on', () => {
	it('lists a giver who stopped, not one who gave lately, and says what it is for', async () => {
		const fund = await one(`insert into fund (name) values ($1) returning id`, [fake('Lapse fund')]);
		const unit = async (name: string) => (await one(`insert into giving_unit (kind, person_id, name) values ('individual', $1, $2) returning id`, [(await makePerson()).id, name])).id as string;
		const stopped = await unit(fake('Stopped giver'));
		const steady = await unit(fake('Steady giver'));
		const gift = (u: string, daysAgo: number) => q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, current_date - $3::int, 5000, 'cash', 'test')`, [u, fund.id, daysAgo]);
		await gift(stopped, 200);
		await gift(steady, 200);
		await gift(steady, 10);
		const r = await get('pastor', '/api/v1/reports/standard/givers-to-check-on');
		expect(r.body.note).toBe('For pastoral care, not collections.');
		const hrefs = r.body.rows.map((x: any) => x.href);
		expect(hrefs).toContain(`/giving/${stopped}`);
		expect(hrefs).not.toContain(`/giving/${steady}`);
	});
});
