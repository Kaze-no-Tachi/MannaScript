/**
 * MCP Part 3 and 4: write tools (scope, permissions, the same records and audit rows as the app's own
 * routes, one "mcp" audit row per call, annotations) and the help for the model (church_overview, prompts).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { as, userOf, type RoleKey } from '../helpers/session';
import { q, one, maxAuditId, auditSince } from '../helpers/db';
import { makeHousehold, makePerson } from '../helpers/fixtures';
import { callTool, personalToken, rpc, setMcp } from '../helpers/mcp';
import { loadActor } from '../../src/lib/server/actor';

const WRITE = ['record_visit', 'assign_follow_up', 'add_tag', 'remove_tag', 'add_person', 'record_spiritual_event', 'record_service_count'];
const RW = ['mannascript:read', 'mannascript:write'];
const tokens: Partial<Record<RoleKey, string>> = {};
const tok = async (role: RoleKey, scopes = RW) => (tokens[role] ??= (await personalToken(role, scopes)).token);

/** The service's own audit rows (not the mcp row), as "action entity". */
const serviceRows = (rows: any[]) => rows.filter((r) => r.action !== 'mcp').map((r) => `${r.action} ${r.entity}`);

async function listTools(t: string) {
	return ((await rpc(t, 'tools/list')).body.result?.tools ?? []) as { name: string; annotations?: Record<string, unknown> }[];
}

beforeAll(async () => {
	await setMcp(true);
});
afterAll(async () => {
	await setMcp(false);
});

describe('write tools: scope and permissions', () => {
	it('a read-only token lists no write tools, and calling one is refused', async () => {
		const ro = (await personalToken('clerk', ['mannascript:read'])).token;
		const names = (await listTools(ro)).map((t) => t.name);
		for (const w of WRITE) expect(names).not.toContain(w);
		const p = await makePerson({ nonMemberStatus: 'visitor' });
		const r = await callTool(ro, 'record_visit', { personId: p.id, outcomes: ['visited'] });
		expect(r.isError).toBe(true);
		expect(await one('select count(*)::int as n from visit where person_id = $1', [p.id])).toEqual({ n: 0 });
	});

	it('lists write tools with annotations: not read-only, not destructive, idempotent where true', async () => {
		const tools = await listTools(await tok('clerk'));
		const by = Object.fromEntries(tools.map((t) => [t.name, t.annotations]));
		for (const w of WRITE) expect(by[w], w).toMatchObject({ readOnlyHint: false, destructiveHint: false });
		expect(by.add_tag).toMatchObject({ idempotentHint: true });
		expect(by.remove_tag).toMatchObject({ idempotentHint: true });
		expect(by.assign_follow_up).toMatchObject({ idempotentHint: true });
		expect(by.record_visit).toMatchObject({ idempotentHint: false });
		expect(by.add_person).toMatchObject({ idempotentHint: false });
		expect(by.record_spiritual_event).toMatchObject({ idempotentHint: false });
		expect(by.record_service_count).toMatchObject({ idempotentHint: true });
	});

	it('each role sees only the write tools its permissions allow', async () => {
		const names = async (role: RoleKey) => (await listTools(await tok(role))).map((t) => t.name).filter((n) => WRITE.includes(n)).sort();
		expect(await names('deacon')).toEqual([]);
		expect(await names('treasurer')).toEqual([]);
		expect(await names('teacher')).toEqual([]);
		expect(await names('visitation')).toEqual(['assign_follow_up', 'record_visit']);
		expect(await names('usher')).toEqual(['record_service_count']);
		expect(await names('pastor')).toEqual([...WRITE].sort());
	});

	it('the service refuses a tool call the role cannot make, and the refusal is audited', async () => {
		const { callTool: run } = await import('../../src/lib/server/mcp/server');
		const { WRITE_TOOLS } = await import('../../src/lib/server/mcp/tools/write');
		const deacon = (await loadActor(userOf('deacon').id))!;
		const ctx = { actor: deacon, tokenId: 'test', kind: 'personal' as const, scopes: RW as any, appName: 'Test' };
		const mark = await maxAuditId();
		const r = await run(ctx, WRITE_TOOLS.find((t) => t.name === 'add_person')!, { firstName: 'Nope', lastName: 'Deacon' });
		expect(r.isError).toBe(true);
		expect(r.content[0].text).toMatch(/does not have access/);
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'mcp', entity: 'mcp', entity_id: 'add_person' });
		expect(rows[0].meta.refused).toBeTruthy();
		expect(await one(`select count(*)::int as n from person where last_name = 'Deacon' and first_name = 'Nope'`)).toEqual({ n: 0 });
	});
});

describe('write tools do what the app does', () => {
	it('record_visit: the same visit and audit rows as Record a visit, plus one mcp row naming the ids', async () => {
		const clerk = await as('clerk');
		const a = await makePerson({ nonMemberStatus: 'visitor' });
		const b = await makePerson({ nonMemberStatus: 'visitor' });
		const m1 = await maxAuditId();
		expect((await clerk.post('/api/v1/visits', { personId: a.id, outcomes: ['visited', 'invited'], note: 'Sample note', nextStep: 'Call Friday', nextStepDue: '2026-12-31' })).status).toBe(201);
		const viaApp = serviceRows(await auditSince(m1));
		const m2 = await maxAuditId();
		const r = await callTool(await tok('clerk'), 'record_visit', { personId: b.id, outcomes: ['visited', 'invited'], note: 'Sample note', nextStep: 'Call Friday', nextStepDue: '2026-12-31' });
		expect(r.isError, r.text).toBe(false);
		expect(r.text).toMatch(/\/members\//);
		const rows = await auditSince(m2);
		expect(serviceRows(rows)).toEqual(viaApp);
		const mcp = rows.filter((x) => x.action === 'mcp');
		expect(mcp).toHaveLength(1);
		expect(mcp[0]).toMatchObject({ entity: 'mcp', entity_id: 'record_visit' });
		expect(mcp[0].meta.ids).toEqual(expect.arrayContaining([r.data.visitId, b.id]));
		const [va] = await q('select outcomes, note, workers from visit where person_id = $1', [a.id]);
		const [vb] = await q('select outcomes, note, workers from visit where person_id = $1', [b.id]);
		expect(vb).toEqual(va);
	});

	it('record_visit with Saved writes the salvation, as the app does', async () => {
		const p = await makePerson({ nonMemberStatus: 'visitor' });
		const r = await callTool(await tok('pastor'), 'record_visit', { personId: p.id, outcomes: ['saved'], visitDate: '2026-12-15' });
		expect(r.isError, r.text).toBe(false);
		expect(r.data.salvationRecordId).toBeTruthy();
		expect(await one(`select type, event_date::text as d from spiritual_record where person_id = $1`, [p.id])).toEqual({ type: 'salvation', d: '2026-12-15' });
	});

	it('assign_follow_up: the same follow-up and audit rows as Assign; again changes nothing', async () => {
		const clerk = await as('clerk');
		const worker = await makePerson({ firstName: 'Mcpwalker', visitationWorker: true });
		const a = await makePerson({ nonMemberStatus: 'visitor' });
		const b = await makePerson({ nonMemberStatus: 'visitor' });
		const body = { assignee: `person:${worker.id}`, nextStep: 'Visit Tuesday', nextStepDue: '2026-12-29' };
		const m1 = await maxAuditId();
		expect((await clerk.patch(`/api/v1/people/${a.id}/follow-up`, body)).status).toBe(200);
		const viaApp = serviceRows(await auditSince(m1));
		const m2 = await maxAuditId();
		const r = await callTool(await tok('clerk'), 'assign_follow_up', { personId: b.id, ...body });
		expect(r.isError, r.text).toBe(false);
		expect(serviceRows(await auditSince(m2))).toEqual(viaApp);
		const sel = 'select follow_up_person_id, follow_up_team_id, follow_up_step, follow_up_due::text from person where id = $1';
		expect(await one(sel, [b.id])).toEqual(await one(sel, [a.id]));
		expect((await callTool(await tok('clerk'), 'assign_follow_up', { personId: b.id, ...body })).isError).toBe(false);
		expect(await one(sel, [b.id])).toEqual(await one(sel, [a.id]));
		// A prospect cannot be assigned visits.
		const prospect = await makePerson({ nonMemberStatus: 'prospect' });
		expect((await callTool(await tok('clerk'), 'assign_follow_up', { personId: b.id, assignee: `person:${prospect.id}` })).isError).toBe(true);
	});

	it('add_tag and remove_tag on a person and a household, idempotent, with the same audit rows as the app', async () => {
		const clerk = await as('clerk');
		const p = await makePerson();
		const h = await makeHousehold();
		const tag = `mcptag${Date.now().toString(36)}`;
		const m1 = await maxAuditId();
		expect((await clerk.post(`/api/v1/people/${p.id}/tags`, { name: tag })).status).toBe(201);
		const viaApp = serviceRows(await auditSince(m1));
		const t = await tok('clerk');
		const p2 = await makePerson();
		const m2 = await maxAuditId();
		const add = await callTool(t, 'add_tag', { personId: p2.id, name: tag });
		expect(add.isError, add.text).toBe(false);
		expect(add.data.added).toBe(true);
		expect(serviceRows(await auditSince(m2))).toEqual(viaApp);
		const hh = await callTool(t, 'add_tag', { householdId: h.id, name: tag });
		expect(hh.data.added).toBe(true);
		expect(await one('select count(*)::int as n from household_tag where household_id = $1', [h.id])).toEqual({ n: 1 });
		expect((await callTool(t, 'add_tag', { householdId: h.id, name: tag })).data.added).toBe(false);
		const rm = await callTool(t, 'remove_tag', { personId: p.id, name: tag });
		expect(rm.data.removed).toBe(true);
		expect((await callTool(t, 'remove_tag', { personId: p.id, name: tag })).data.removed).toBe(false);
		expect((await callTool(t, 'add_tag', { name: tag })).isError).toBe(true);
		expect((await callTool(t, 'add_tag', { personId: p.id, householdId: h.id, name: tag })).isError).toBe(true);
	});

	it('add_person adds a visitor with a household, the same records and audit rows as Add a person', async () => {
		const clerk = await as('clerk');
		const lastA = `Mcpapp${Date.now().toString(36)}`;
		const lastB = `Mcptool${Date.now().toString(36)}`;
		const m1 = await maxAuditId();
		const app = await clerk.post('/api/v1/people/add', { firstName: 'Tobias', lastName: lastA, mobilePhone: '812-555-0190', household: { mode: 'new', role: 'head', city: 'Sampletown', state: 'IN' }, joining: 'visitor', firstVisitDate: '2026-12-13' });
		expect(app.status).toBe(201);
		const viaApp = serviceRows(await auditSince(m1));
		const m2 = await maxAuditId();
		const r = await callTool(await tok('clerk'), 'add_person', { firstName: 'Tobias', lastName: lastB, mobilePhone: '812-555-0190', firstVisitDate: '2026-12-13', newHousehold: { city: 'Sampletown', state: 'IN' } });
		expect(r.isError, r.text).toBe(false);
		expect(serviceRows(await auditSince(m2))).toEqual(viaApp);
		const sel = `select p.non_member_status, p.first_visit_date::text, p.household_role, h.name, h.city from person p join household h on h.id = p.household_id where p.id = $1`;
		const a = await one(sel, [app.body.person.id]);
		const b = await one(sel, [r.data.personId]);
		expect({ ...b, name: b.name.replace(lastB, 'X') }).toEqual({ ...a, name: a.name.replace(lastA, 'X') });
		expect(b.non_member_status).toBe('visitor');
		// Never into membership.
		expect(await one('select count(*)::int as n from membership_event where person_id = $1', [r.data.personId])).toEqual({ n: 0 });
	});

	it('record_spiritual_event: saved and baptized, with the app\'s duplicate rules', async () => {
		const t = await tok('clerk');
		const p = await makePerson();
		const s1 = await callTool(t, 'record_spiritual_event', { personId: p.id, kind: 'saved', eventDate: '2026-11-01', place: 'Sunday service' });
		expect(s1.isError, s1.text).toBe(false);
		const s2 = await callTool(t, 'record_spiritual_event', { personId: p.id, kind: 'saved', eventDate: '2026-11-08' });
		expect(s2.isError).toBe(true);
		expect(s2.text).toMatch(/Already saved/);
		const b1 = await callTool(t, 'record_spiritual_event', { personId: p.id, kind: 'baptized', eventDate: '2026-11-15' });
		expect(b1.isError, b1.text).toBe(false);
		expect((await callTool(t, 'record_spiritual_event', { personId: p.id, kind: 'baptized', eventDate: '2026-11-22' })).text).toMatch(/Already baptized here/);
		const b2 = await callTool(t, 'record_spiritual_event', { personId: p.id, kind: 'baptized', eventDate: '2010-05-02', elsewhere: true, place: 'Sample Baptist Church' });
		expect(b2.isError, b2.text).toBe(false);
		expect(await one(`select count(*)::int as n from spiritual_record where person_id = $1 and deleted_at is null`, [p.id])).toEqual({ n: 3 });
	});
});

describe('help for the model', () => {
	const overview = async (role: RoleKey) => JSON.parse((await rpc(await tok(role), 'resources/read', { uri: 'mannascript://church/overview' })).body.result.contents[0].text);

	it('church_overview: the church, your permissions and tools; funds only with a giving permission', async () => {
		const pastor = await overview('pastor');
		expect(pastor.church.name).toBeTruthy();
		expect(pastor.you.permissions).toContain('giving.view');
		expect(pastor.you.permissions).not.toContain('admin.users');
		expect(pastor.tools).toEqual(expect.arrayContaining(['record_visit', 'add_person']));
		expect(Array.isArray(pastor.funds)).toBe(true);
		const clerk = await overview('clerk');
		expect(clerk.funds).toBeNull();
		expect(JSON.stringify(clerk)).not.toMatch(/amount|cents/i);
		const deacon = await overview('deacon');
		expect(deacon.tools).not.toContain('add_person');
	});

	it('lists the prompts each role may use; giving_report only with giving.view', async () => {
		const names = async (role: RoleKey) => ((await rpc(await tok(role), 'prompts/list')).body.result?.prompts ?? []).map((p: any) => p.name).sort();
		expect(await names('pastor')).toEqual(['giving_report', 'visitation_night_plan', 'weekly_follow_up']);
		expect(await names('clerk')).toEqual(['visitation_night_plan', 'weekly_follow_up']);
		expect(await names('teacher')).toEqual([]);
		const g = await rpc(await tok('pastor'), 'prompts/get', { name: 'giving_report', arguments: { from: '2026-01-01' } });
		expect(g.body.result.messages[0].content.text).toMatch(/giving_summary/);
		expect((await rpc(await tok('clerk'), 'prompts/get', { name: 'giving_report', arguments: {} })).body.error).toBeTruthy();
	});
});
