/**
 * Service attendance (head counts): the Usher records and sees nothing else, edits keep the old number,
 * Sunday school's number comes from the class reports, special meetings, a pass as the counter, the
 * report's averages and last year, the dashboard line, and the MCP tools.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { as, userOf } from '../helpers/session';
import { q, one, maxAuditId, auditSince } from '../helpers/db';
import { makePerson } from '../helpers/fixtures';
import { callTool, personalToken, setMcp } from '../helpers/mcp';
import { addDays, lastSunday } from '../../src/lib/attendance';

let svc: string;
let ssService: string;
const html = async (role: Parameters<typeof as>[0], path: string) => {
	const r = await (await as(role)).fetch(path, { headers: { accept: 'text/html' } });
	return { status: r.status, location: r.headers.get('location'), html: await r.text() };
};

beforeAll(async () => {
	svc = (await (await as('administrator')).post('/api/v1/services', { name: `Test morning ${Date.now()}`, weekday: 0, time: '10:45' })).body.id;
	ssService = (await one(`select id from service where sunday_school`)).id;
});
afterAll(async () => {
	await setMcp(false);
	await (await import('../../src/lib/server/db')).closeDb();
});

describe('the Usher', () => {
	it('records a count and can do nothing else', async () => {
		const usher = await as('usher');
		const r = await usher.post('/api/v1/attendance/counts', { date: '2025-06-01', serviceId: svc, total: 120, children: 30, visitors: 4, note: 'Warm' });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		expect(r.body.count).toMatchObject({ total: 120, children: 30, visitors: 4, enteredBy: userOf('usher').id });
		expect((await usher.get('/api/v1/attendance?date=2025-06-01')).body.counts.map((c: any) => c.total)).toContain(120);
		// Lands on the count form; sees no report, no people, no groups, no settings.
		const dash = await html('usher', '/');
		expect(dash.status).toBe(303);
		expect(dash.location).toBe('/attendance');
		expect((await html('usher', '/attendance')).status).toBe(200);
		for (const path of ['/attendance/report', '/members', '/groups', '/reports', '/settings/church', '/giving']) expect((await html('usher', path)).status, path).not.toBe(200);
		for (const path of ['/api/v1/attendance/report', '/api/v1/people', '/api/v1/groups', '/api/v1/audit']) expect((await usher.get(path)).status, path).toBe(403);
		expect((await usher.post('/api/v1/services', { name: 'Nope', weekday: 1, time: '19:00' })).status).toBe(403);
		expect((await usher.patch(`/api/v1/services/${svc}`, { active: false })).status).toBe(403);
		// The menu: the count form and nothing more.
		const form = await html('usher', '/attendance');
		expect(form.html).toContain('href="/attendance"');
		expect(form.html).not.toContain('href="/attendance/report"');
		expect(form.html).not.toContain('href="/members"');
	});

	it('cannot be counted twice: saving again changes the count and keeps the old number in the history', async () => {
		const clerk = await as('clerk');
		const mark = await maxAuditId();
		const r = await clerk.post('/api/v1/attendance/counts', { date: '2025-06-01', serviceId: svc, total: 125 });
		expect(r.status).toBe(200);
		expect(r.body.created).toBe(false);
		expect(r.body.count).toMatchObject({ total: 125, enteredBy: userOf('usher').id, editedBy: userOf('clerk').id });
		expect(r.body.count.editedAt).toBeTruthy();
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'update', entity: 'service_count', before: { total: 120 }, after: { total: 125 } });
		expect(await one(`select count(*)::int as n from service_count where service_id = $1 and count_date = '2025-06-01'`, [svc])).toEqual({ n: 1 });
	});

	it('refuses dates to come, impossible numbers, and a count with no service', async () => {
		const usher = await as('usher');
		expect((await usher.post('/api/v1/attendance/counts', { date: addDays(new Date().toISOString().slice(0, 10), 3), serviceId: svc, total: 5 })).status).toBe(400);
		expect((await usher.post('/api/v1/attendance/counts', { date: '2025-06-08', serviceId: svc, total: 10, children: 11 })).status).toBe(400);
		expect((await usher.post('/api/v1/attendance/counts', { date: '2025-06-08', serviceId: svc, total: -1 })).status).toBe(400);
		expect((await usher.post('/api/v1/attendance/counts', { date: '2025-06-08', total: 10 })).status).toBe(400);
		expect((await usher.post('/api/v1/attendance/counts', { date: '2025-06-08', serviceId: svc, specialName: 'Both', total: 10 })).status).toBe(400);
	});
});

describe('special meetings and Sunday school', () => {
	it('counts a special meeting by name, and the same name again changes it', async () => {
		const usher = await as('usher');
		const name = `Revival night ${Date.now()}`;
		expect((await usher.post('/api/v1/attendance/counts', { date: '2025-06-03', specialName: name, total: 88 })).status).toBe(201);
		const again = await usher.post('/api/v1/attendance/counts', { date: '2025-06-03', specialName: name.toUpperCase(), total: 91 });
		expect(again.status).toBe(200);
		expect(again.body.count).toMatchObject({ specialName: name, total: 91 });
	});

	it('takes the Sunday school number from the class reports once any class has reported', async () => {
		const usher = await as('usher');
		const date = '2025-06-15';
		// No class reported yet: the usher may enter a head count.
		expect((await usher.post('/api/v1/attendance/counts', { date, serviceId: ssService, total: 70 })).status).toBe(201);
		const [c1] = await q(`insert into "group" (name, kind) values ('Count class A', 'class') returning id`);
		const [c2] = await q(`insert into "group" (name, kind) values ('Count class B', 'class') returning id`);
		await q(`insert into ss_report (group_id, report_date, enrolled, present, visitors) values ($1, $3, 12, 9, 1), ($2, $3, 20, 14, 2)`, [c1.id, c2.id, date]);
		const form = (await usher.get(`/api/v1/attendance?date=${date}`)).body;
		expect(form.sundaySchool).toEqual({ total: 23, classes: 2 });
		const refused = await usher.post('/api/v1/attendance/counts', { date, serviceId: ssService, total: 75 });
		expect(refused.status).toBe(409);
		expect(refused.body.error).toContain('class reports');
		// The report uses the classes' total, not the head count.
		const report = (await (await as('pastor')).get('/api/v1/attendance/report?year=2025')).body;
		const ss = report.services.find((s: any) => s.id === ssService);
		expect(ss.weeks.find((w: any) => w.date === date)).toMatchObject({ total: 23, fromClasses: true });
	});
});

describe('a pass', () => {
	it('records as the person and device, with audit source pass', async () => {
		const { saveCount } = await import('../../src/lib/server/services/attendance');
		const p = await makePerson({ firstName: 'Sarah', lastName: 'Exampleton' });
		const [d] = await q(`insert into pass_device (person_id, token_hash, label, expires_at) values ($1, $2, 'iPhone, Safari', now() + interval '1 year') returning id`, [p.id, `hash-${Date.now()}`]);
		// A pass works on the last 14 days only.
		const day = (await (await as('clerk')).get('/api/v1/attendance')).body.today as string;
		const mark = await maxAuditId();
		const r = await saveCount({ kind: 'pass', personId: p.id, passDeviceId: d.id, name: 'Sarah Exampleton', device: 'iPhone, Safari', ip: '203.0.113.9' }, { date: day, serviceId: svc, total: 33 });
		expect(r.count).toMatchObject({ enteredBy: null, enteredByPersonId: p.id, passDeviceId: d.id });
		const [row] = await auditSince(mark);
		expect(row).toMatchObject({ action: 'create', entity: 'service_count', user_name: 'Sarah Exampleton (pass, iPhone, Safari)', ip: '203.0.113.9', meta: { source: 'pass', personId: p.id, passDeviceId: d.id, device: 'iPhone, Safari' } });
		const form = (await (await as('clerk')).get(`/api/v1/attendance?date=${day}`)).body;
		expect(form.counts.find((c: any) => c.id === r.count.id).enteredBy).toBe('Sarah Exampleton (pass, iPhone, Safari)');
	});
});

describe('the report', () => {
	it('gives the 4-week and year averages, high and low, the same week last year, and months', async () => {
		const admin = await as('administrator');
		const s = (await admin.post('/api/v1/services', { name: `Report test ${Date.now()}`, weekday: 0, time: '18:00' })).body.id;
		const usher = await as('usher');
		const counts: [string, number][] = [
			['2024-06-30', 70],
			['2025-06-01', 80],
			['2025-06-08', 90],
			['2025-06-15', 100],
			['2025-06-22', 110],
			['2025-06-29', 60]
		];
		for (const [date, total] of counts) expect((await usher.post('/api/v1/attendance/counts', { date, serviceId: s, total })).status).toBe(201);
		const report = (await (await as('pastor')).get('/api/v1/attendance/report?year=2025')).body;
		const row = report.services.find((x: any) => x.id === s);
		expect(row.stats.last).toEqual({ date: '2025-06-29', total: 60 });
		expect(row.stats.previous).toEqual({ date: '2025-06-22', total: 110 });
		expect(row.stats.avg4).toBe(90); // 90, 100, 110, 60
		expect(row.stats.avgYear).toBe(88); // 440 / 5
		expect(row.stats.high).toEqual({ date: '2025-06-22', total: 110 });
		expect(row.stats.low).toEqual({ date: '2025-06-29', total: 60 });
		// 52 weeks before June 29, 2025 is June 30, 2024 (both Sundays).
		expect(row.stats.lastYear).toEqual({ date: '2024-06-30', total: 70 });
		expect(row.months).toEqual([{ month: 6, total: 440, average: 88, counts: 5 }]);
		expect(row.yearTotal).toBe(440);
		// The page renders for the pastor, not for the deacon.
		const page = await html('pastor', '/attendance/report?year=2025');
		expect(page.status).toBe(200);
		expect(page.html).toContain('Same week last year');
		expect((await html('deacon', '/attendance/report')).status).toBe(403);
	});

	it('puts "Last Sunday" on the dashboard for those who see the report', async () => {
		const usher = await as('usher');
		const sunday = lastSunday(new Date().toISOString().slice(0, 10));
		const s = (await (await as('administrator')).post('/api/v1/services', { name: 'Sunday afternoon', weekday: 0, time: '14:00' })).body.id;
		expect((await usher.post('/api/v1/attendance/counts', { date: addDays(sunday, -7), serviceId: s, total: 40 })).status).toBe(201);
		expect((await usher.post('/api/v1/attendance/counts', { date: sunday, serviceId: s, total: 46 })).status).toBe(201);
		const dash = await html('pastor', '/');
		expect(dash.html).toContain('data-testid="last-sunday"');
		expect(dash.html).toMatch(/Last Sunday: [^<]*46 afternoon/);
		expect(dash.html).toContain('afternoon up 6');
		expect((await html('deacon', '/')).html).not.toContain('data-testid="last-sunday"');
		await (await as('administrator')).patch(`/api/v1/services/${s}`, { active: false });
	});
});

describe('services in Settings', () => {
	it('are added, changed, moved and turned off by an administrator only', async () => {
		const admin = await as('administrator');
		const a = (await admin.post('/api/v1/services', { name: 'Thursday prayer', weekday: 4, time: '19:00' })).body;
		expect(a).toMatchObject({ name: 'Thursday prayer', weekday: 4, time: '19:00', active: true });
		expect((await admin.post('/api/v1/services', { name: 'Bad time', weekday: 4, time: '7pm' })).status).toBe(400);
		expect((await admin.patch(`/api/v1/services/${a.id}`, { name: 'Thursday prayer meeting', time: '18:30' })).body).toMatchObject({ name: 'Thursday prayer meeting', time: '18:30' });
		const before = (await admin.get('/api/v1/services')).body.map((s: any) => s.id);
		await admin.patch(`/api/v1/services/${a.id}`, { move: 'up' });
		const after = (await admin.get('/api/v1/services')).body.map((s: any) => s.id);
		expect(after.indexOf(a.id)).toBe(before.indexOf(a.id) - 1);
		await admin.patch(`/api/v1/services/${a.id}`, { active: false });
		// A turned-off service is not offered on the count form.
		expect((await (await as('usher')).get('/api/v1/attendance')).body.services.map((s: any) => s.id)).not.toContain(a.id);
		expect((await (await as('pastor')).post('/api/v1/services', { name: 'Nope', weekday: 1, time: '19:00' })).status).toBe(403);
		expect((await admin.patch(`/api/v1/services/not-a-uuid`, { active: true })).status).toBe(404);
		const page = await html('administrator', '/settings/church');
		expect(page.html).toContain('Thursday prayer meeting');
	});
});

describe('MCP', () => {
	it('record_service_count records for an usher (audited as from MCP) and attendance_report reads for the pastor', async () => {
		await setMcp(true);
		const usherTok = (await personalToken('usher', ['mannascript:read', 'mannascript:write'])).token;
		const svcName = (await one('select name from service where id = $1', [svc])).name;
		const mark = await maxAuditId();
		const r = await callTool(usherTok, 'record_service_count', { date: '2025-06-22', service: svcName, total: 131 });
		expect(r.isError, r.text).toBe(false);
		expect(r.data).toMatchObject({ total: 131, created: true });
		const rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity}`).sort()).toEqual(['create service_count', 'mcp mcp']);
		expect(rows.find((x) => x.entity === 'service_count').meta).toMatchObject({ source: 'mcp' });
		expect((await callTool(usherTok, 'record_service_count', { date: '2025-06-22', service: 'No such service', total: 1 })).isError).toBe(true);
		// The usher cannot read the report; the pastor can.
		expect((await callTool(usherTok, 'attendance_report', { year: 2025 })).isError).toBe(true);
		const pastorTok = (await personalToken('pastor')).token;
		const rep = await callTool(pastorTok, 'attendance_report', { year: 2025 });
		expect(rep.isError, rep.text).toBe(false);
		expect(rep.data.services.find((s: any) => s.id === svc).weeks.map((w: any) => w.total)).toContain(131);
	});
});
