/**
 * MCP Part 2, the read tools: every tool against every demo role (listed only where the role can use it,
 * refused or answered by the same permission rules as the pages), never pastoral notes, giving only with
 * giving.view, spiritual records only with spiritual.view, one audit row per call (refusals too), and the
 * size cap and paging.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { as, ROLES, userOf, type RoleKey } from '../helpers/session';
import { q, maxAuditId, auditSince } from '../helpers/db';
import { addEvent, enrollInClassTaughtBy, makeHousehold, makePerson, personOf } from '../helpers/fixtures';
import { callTool, personalToken, rpc, setMcp } from '../helpers/mcp';
import { builtinPermissions } from '../../src/lib/permissions';

const PASTORAL = 'Pastoral secret about a family matter, never for tools';
const HOUSE_NOTE = 'Gate code 4242, never for tools';
const tokens = {} as Record<RoleKey, string>;
const f = {} as { person: string; household: string; outside: string; group: string; unit: string; template: string };

const READ = ['search_people', 'get_person', 'get_household', 'list_visitors', 'my_visits', 'birthdays_and_anniversaries', 'church_roll', 'list_groups', 'get_group', 'list_classes', 'sunday_school_report', 'giving_summary', 'fund_totals', 'offerings_status', 'recent_changes', 'attendance_report', 'list_reports', 'run_report', 'list_letter_templates', 'prepare_letters'];

beforeAll(async () => {
	await setMcp(true);
	const h = await makeHousehold('Toolwell', { homePhone: '(812) 555-0191', notes: HOUSE_NOTE, address1: '1 Tool Lane', city: 'Toolton', state: 'IN', postalCode: '47001' });
	f.template = (await q<{ id: string }>(`select id from letter_template where kind = 'first_visit'`))[0].id;
	f.household = h.id;
	f.person = (await makePerson({ householdId: h.id, householdRole: 'head', firstName: 'Tobias', lastName: 'Toolwell', nonMemberStatus: 'visitor', firstVisitDate: '2026-11-01', birthDate: '1975-12-03', mobilePhone: '812-555-0192' })).id;
	f.outside = (await makePerson({ firstName: 'Olive', lastName: 'Toolwell' })).id;
	await addEvent(f.outside, 'received_statement', '2012-04-01');
	await (await as('pastor')).post(`/api/v1/people/${f.person}/pastoral-notes`, { body: PASTORAL });
	await q(`insert into spiritual_record (person_id, type, event_date) values ($1, 'salvation', '2026-11-15')`, [f.person]);
	// The teacher's class holds Tobias, so the teacher may open him and no one else.
	f.group = await enrollInClassTaughtBy(f.person, userOf('teacher').id);
	const t = await as('treasurer');
	f.unit = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: 'Toolwell giving' })).body.id;
	const fund = (await t.post('/api/v1/funds', { name: 'Tool fund ' + Date.now() })).body.id;
	await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, '2026-11-08', 12345, 'check', 'import:csv')`, [f.unit, fund]);
	// Tobias is assigned to the visitation user, so My visits has a stop.
	await (await as('pastor')).patch(`/api/v1/people/${f.person}/follow-up`, { assignee: `person:${await personOf('visitation')}`, nextStep: 'Bring a Gospel of John', nextStepDue: '2026-12-22' });
	for (const role of ROLES) tokens[role] = (await personalToken(role)).token;
});

afterAll(async () => {
	await setMcp(false);
});

/** Arguments that make sense for each tool with the fixtures above. */
const args = (tool: string): Record<string, unknown> =>
	({
		search_people: { query: 'Toolwell' },
		get_person: { personId: f.person },
		get_household: { householdId: f.household },
		list_visitors: { query: 'Toolwell' },
		my_visits: {},
		birthdays_and_anniversaries: { month: 12 },
		church_roll: { limit: 5 },
		list_groups: {},
		get_group: { groupId: f.group },
		list_classes: {},
		sunday_school_report: {},
		giving_summary: { from: '2026-01-01', to: '2026-12-31', householdId: f.household },
		fund_totals: { year: 2026 },
		offerings_status: {},
		recent_changes: {},
		attendance_report: { year: 2026 },
		run_report: { id: 'roll' },
		prepare_letters: { templateId: f.template, personIds: [f.person] }
	})[tool] ?? {};

const REQUIRES: Record<string, string[]> = {
	search_people: ['people.view'],
	get_person: ['people.view', 'people.class'],
	get_household: ['people.view'],
	list_visitors: ['people.view', 'people.class'],
	my_visits: ['visitation.log'],
	birthdays_and_anniversaries: ['people.view'],
	church_roll: ['people.view'],
	list_groups: ['groups.view', 'groups.edit'],
	get_group: ['groups.view', 'groups.edit', 'ss.view', 'ss.edit', 'ss.class'],
	list_classes: ['ss.view'],
	sunday_school_report: ['ss.view'],
	giving_summary: ['giving.view'],
	fund_totals: ['giving.view'],
	offerings_status: ['giving.batch', 'giving.entry', 'giving.view'],
	recent_changes: ['people.view'],
	attendance_report: ['attendance.view'],
	list_reports: ['people.view', 'giving.view', 'attendance.view', 'ss.view'],
	// Listed for any report reader; the roll itself needs people.view (every such built-in role has it).
	run_report: ['people.view', 'giving.view', 'attendance.view', 'ss.view'],
	list_letter_templates: ['letters.send'],
	prepare_letters: ['letters.send']
};
const may = (role: RoleKey, tool: string) => REQUIRES[tool].some((p) => (builtinPermissions(role) as string[]).includes(p));

describe('MCP read tools', () => {
	it('lists only the tools each role can use, all read-only', async () => {
		for (const role of ROLES) {
			const r = await rpc(tokens[role], 'tools/list');
			const names = r.body.result.tools.map((t: any) => t.name).sort();
			expect(names, role).toEqual(READ.filter((t) => may(role, t)).sort());
			for (const t of r.body.result.tools) expect(t.annotations?.readOnlyHint, `${role} ${t.name}`).toBe(true);
		}
	});

	it('every role against every tool: answers where allowed, never pastoral notes or household notes', async () => {
		for (const role of ROLES) {
			const perms = builtinPermissions(role) as string[];
			for (const tool of READ) {
				const r = await callTool(tokens[role], tool, args(tool));
				expect(r.text, `${role} ${tool}`).not.toContain(PASTORAL);
				expect(r.text, `${role} ${tool}`).not.toContain(HOUSE_NOTE);
				if (!may(role, tool)) {
					// Not listed, so the client cannot call it.
					expect(r.isError, `${role} ${tool}`).toBe(true);
					continue;
				}
				expect(r.isError, `${role} ${tool}: ${r.text.slice(0, 200)}`).toBe(false);
				if (tool === 'get_person') {
					expect('spiritual' in r.data, `${role} spiritual`).toBe(perms.includes('spiritual.view'));
					expect('giving' in r.data, `${role} giving`).toBe(perms.includes('giving.view'));
					expect(JSON.stringify(r.data)).not.toMatch(/pastoral/i);
				}
				if (tool === 'get_household') expect('giving' in r.data, `${role} household giving`).toBe(perms.includes('giving.view'));
				if (!perms.includes('giving.view')) expect(r.text, `${role} ${tool}`).not.toMatch(/12345|123\.45/);
			}
		}
	});

	it('returns the same answers as the pages', async () => {
		const p = await callTool(tokens.pastor, 'get_person', { personId: f.person });
		expect(p.data).toMatchObject({ name: 'Tobias Toolwell', status: 'Visitor', mobilePhone: '812-555-0192', household: { id: f.household } });
		expect(p.data.spiritual.map((s: any) => s.type)).toEqual(['salvation']);
		expect(p.data.giving).toMatchObject({ unitId: f.unit });
		const g = await callTool(tokens.treasurer, 'giving_summary', { from: '2026-11-01', to: '2026-11-30', personId: f.person });
		expect(g.data.totalCents).toBe(12345);
		expect((await callTool(tokens.treasurer, 'giving_summary', { from: '2026-12-01', to: '2026-12-31', unitId: f.unit })).data.totalCents).toBe(0);
		const s = await callTool(tokens.clerk, 'search_people', { query: '812 555 0192' });
		expect(s.data.items.map((x: any) => x.id)).toContain(f.person);
		const v = await callTool(tokens.visitation, 'my_visits', {});
		expect(v.data.items.flatMap((x: any) => x.people.map((p: any) => p.id))).toContain(f.person);
		const roll = await callTool(tokens.clerk, 'church_roll', { limit: 100 });
		expect(roll.data.count).toBeGreaterThan(0);
		expect(roll.data.byHowReceived).toBeTypeOf('object');
	});

	it('the teacher reads their own class only; a refusal is audited', async () => {
		expect((await callTool(tokens.teacher, 'get_person', { personId: f.person })).isError).toBe(false);
		const mark = await maxAuditId();
		const r = await callTool(tokens.teacher, 'get_person', { personId: f.outside });
		expect(r.isError).toBe(true);
		const rows = (await auditSince(mark)).filter((x) => x.action === 'mcp');
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ entity: 'mcp', entity_id: 'get_person' });
		expect(rows[0].meta.refused).toBeTruthy();
	});

	it('writes one audit row per call, naming the tool and the ids, never the response', async () => {
		const mark = await maxAuditId();
		await callTool(tokens.pastor, 'get_person', { personId: f.person });
		await callTool(tokens.pastor, 'fund_totals', { year: 2026 });
		const rows = (await auditSince(mark)).filter((x) => x.action === 'mcp');
		expect(rows.map((x) => `${x.entity} ${x.entity_id}`)).toEqual(['mcp get_person', 'mcp:giving fund_totals']);
		expect(rows[0].meta).toMatchObject({ source: 'mcp', tool: 'get_person', kind: 'personal' });
		expect(rows[0].meta.ids).toEqual([f.person]);
		expect(rows[0].user_id).toBe(userOf('pastor').id);
		expect(JSON.stringify(rows)).not.toContain('812-555-0192');
		// Tool calls stay out of the dashboard's recent changes (and of the tool that reads them).
		const recent = await callTool(tokens.pastor, 'recent_changes', { limit: 50 });
		expect(JSON.stringify(recent.data)).not.toMatch(/get_person|fund_totals/);
		// Giving tool rows are hidden from people without giving permissions in the audit log.
		const { GIVING_ENTITIES } = await import('../../src/lib/server/audit');
		expect(GIVING_ENTITIES).toContain('mcp:giving');
	});

	it('pages long lists and refuses oversized or invalid requests', async () => {
		const one = await callTool(tokens.clerk, 'church_roll', { limit: 1 });
		expect(one.data.items).toHaveLength(1);
		if (one.data.count > 1) {
			expect(one.data.next_offset).toBe(1);
			const two = await callTool(tokens.clerk, 'church_roll', { limit: 1, offset: 1 });
			expect(two.data.items[0].id).not.toBe(one.data.items[0].id);
		}
		const tooMany = await callTool(tokens.clerk, 'church_roll', { limit: 101 });
		expect(tooMany.isError).toBe(true);
		// The size cap: a tool answer over the limit is refused, not truncated.
		const { callTool: run, MAX_RESULT_CHARS } = await import('../../src/lib/server/mcp/server');
		const { resolveBearer } = await import('../../src/lib/server/mcp/tokens');
		const { defineTool } = await import('../../src/lib/server/mcp/define');
		const ctx = (await resolveBearer(tokens.clerk, null))!;
		const big = defineTool({ name: 'big', title: 'Big', description: 'x', scope: 'mannascript:read', input: {}, run: async () => ({ summary: 'big', data: 'x'.repeat(MAX_RESULT_CHARS + 1) }) });
		const out = await run(ctx, big, {});
		expect(out.isError).toBe(true);
		expect(out.content[0].text).toMatch(/more than one answer can carry/);
	});
});

describe('MCP reports', () => {
	it('lists and runs reports with the pages\' column checks; giving runs are audited', async () => {
		const pastorList = (await callTool(tokens.pastor, 'list_reports')).data;
		expect(pastorList.standard.map((r: any) => r.id)).toContain('giving-by-fund');
		const deaconList = (await callTool(tokens.deacon, 'list_reports')).data;
		expect(deaconList.standard.map((r: any) => r.id)).not.toContain('giving-by-fund');

		// A standard giving report: the pastor gets dollars and the run is audited; the deacon is refused.
		const mark = await maxAuditId();
		const g = await callTool(tokens.pastor, 'run_report', { id: 'giving-by-fund', range: 'custom', from: '2026-11-01', to: '2026-11-30' });
		expect(g.isError, g.text.slice(0, 300)).toBe(false);
		expect(g.data.range).toEqual({ from: '2026-11-01', to: '2026-11-30' });
		expect(JSON.stringify(g.data)).toMatch(/123\.45/);
		const rows = (await auditSince(mark)).filter((a: any) => a.entity === 'report:giving');
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'open', entity_id: 'giving-by-fund', meta: { output: 'mcp', source: 'mcp' } });
		expect((await callTool(tokens.deacon, 'run_report', { id: 'giving-by-fund' })).isError).toBe(true);
		expect((await callTool(tokens.pastor, 'run_report', { id: 'no-such-report' })).isError).toBe(true);

		// A custom report the pastor shares with Deacons: the deacon runs it without its giving column.
		const made = await (await as('pastor')).post('/api/v1/reports/custom', { name: `Toolwell envelopes ${Date.now()}`, subject: 'people', filters: { q: 'Toolwell' }, columns: ['name', 'envelope'], sharedRoles: ['deacon'] });
		expect(made.status, JSON.stringify(made.body)).toBe(201);
		const listed = (await callTool(tokens.deacon, 'list_reports')).data;
		expect(listed.churchReports.map((r: any) => r.id)).toContain(made.body.id);
		const d = await callTool(tokens.deacon, 'run_report', { id: made.body.id });
		expect(d.isError, d.text.slice(0, 300)).toBe(false);
		expect(d.data.columns.map((c: any) => c.label)).toEqual(['Name']);
		expect(d.data.hiddenColumns).toBe("1 column is hidden because you can't see giving.");
		const p = await callTool(tokens.pastor, 'run_report', { id: made.body.id });
		expect(p.data.columns.length).toBe(2);
	});
});
