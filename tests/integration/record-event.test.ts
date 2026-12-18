/** Record an event: one entry point for salvation, baptism and the church book, with a permission check per record. */
import { describe, it, expect, beforeAll } from 'vitest';
import { as, base, ROLES } from '../helpers/session';
import { Client } from '../helpers/client';
import { auditSince, maxAuditId, q } from '../helpers/db';
import { addEvent, fake, makePerson } from '../helpers/fixtures';
import { builtinPermissions } from '../../src/lib/permissions';
import pg from 'pg';

/** The database owner, for the test-only trigger that forces a failure (the app user cannot create triggers). */
async function asOwner(sql: string) {
	const c = new pg.Client({ connectionString: process.env.TEST_DATABASE_OWNER_URL });
	await c.connect();
	try {
		await c.query(sql);
	} finally {
		await c.end();
	}
}

/** A signed-in user holding exactly these permissions (through a custom role). */
async function userWith(perms: string[], label: string) {
	const admin = await as('administrator');
	const role = (await admin.post('/api/v1/roles', { name: `${label} ${fake('r')}`, cloneFrom: 'deacon', permissions: perms })).body;
	const email = `${label.toLowerCase().replace(/\W+/g, '-')}-${Date.now().toString(36)}@test.example`;
	const r = await admin.post('/api/v1/users', { name: label, email, password: 'record-event-pw-1', roleKeys: [role.key] });
	if (r.status !== 201) throw new Error(JSON.stringify(r.body));
	const c = new Client(base());
	await c.signIn(email, 'record-event-pw-1');
	return c;
}

let peopleOnly: Client;
let spiritualOnly: Client;
const view = builtinPermissions('deacon').filter((p) => !p.endsWith('.edit') && !p.startsWith('spiritual.'));

beforeAll(async () => {
	peopleOnly = await userWith([...view, 'people.view', 'people.edit'], 'People only');
	spiritualOnly = await userWith([...view, 'people.view', 'spiritual.view', 'spiritual.edit'], 'Spiritual only');
});

const rows = async (personId: string) => ({
	events: (await q(`select type from membership_event where person_id = $1 and deleted_at is null`, [personId])).map((r) => r.type),
	spiritual: (await q(`select type, elsewhere, accepted from spiritual_record where person_id = $1 and deleted_at is null order by type`, [personId]))
});

describe('Record an event', () => {
	it('records received by experience and baptism with the baptism and the salvation, one audit row each', async () => {
		const p = await makePerson();
		const mark = await maxAuditId();
		const r = await (await as('clerk')).post(`/api/v1/people/${p.id}/events`, { kind: 'received_experience_baptism', eventDate: '2026-11-01', baptism: { eventDate: '2026-10-25', byWhom: 'Bro. Sample' }, salvation: { eventDate: '2026-09-14', byWhom: 'Sis. Example' } });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		const got = await rows(p.id);
		expect(got.events).toEqual(['received_experience_baptism']);
		expect(got.spiritual.map((s: any) => [s.type, s.elsewhere])).toEqual([['baptism', false], ['salvation', false]]);
		const audit = await auditSince(mark);
		expect(audit.map((a) => a.entity).sort()).toEqual(['membership_event', 'spiritual_record', 'spiritual_record']);
		const [b] = await q(`select event_date::text as d, by_whom from spiritual_record where person_id = $1 and type = 'baptism'`, [p.id]);
		expect(b).toEqual({ d: '2026-10-25', by_whom: 'Bro. Sample' });
	});

	it('saves nothing when the third write fails', async () => {
		const p = await makePerson();
		await asOwner(`create or replace function ms_test_fail() returns trigger language plpgsql as $$ begin if new.by_whom = 'FAIL-THIRD-WRITE' then raise exception 'forced failure'; end if; return new; end $$`);
		await asOwner(`create trigger ms_test_fail before insert on spiritual_record for each row execute function ms_test_fail()`);
		try {
			const r = await (await as('clerk')).post(`/api/v1/people/${p.id}/events`, { kind: 'received_experience_baptism', eventDate: '2026-11-01', salvation: { eventDate: '2026-09-14', byWhom: 'FAIL-THIRD-WRITE' } });
			expect(r.status).toBe(500);
		} finally {
			await asOwner(`drop trigger ms_test_fail on spiritual_record`);
			await asOwner(`drop function ms_test_fail()`);
		}
		expect(await rows(p.id)).toEqual({ events: [], spiritual: [] });
	});

	it('never records a second baptism here or a second salvation', async () => {
		const p = await makePerson();
		const c = await as('clerk');
		expect((await c.post(`/api/v1/people/${p.id}/events`, { kind: 'saved', eventDate: '2026-01-04' })).status).toBe(201);
		const again = await c.post(`/api/v1/people/${p.id}/events`, { kind: 'saved', eventDate: '2026-02-01' });
		expect(again.status).toBe(409);
		expect(again.body.error).toMatch(/profession of assurance/);
		expect((await c.post(`/api/v1/people/${p.id}/events`, { kind: 'baptized', eventDate: '2026-01-11' })).status).toBe(201);
		expect((await c.post(`/api/v1/people/${p.id}/events`, { kind: 'baptized', eventDate: '2026-01-18' })).status).toBe(409);
		const reb = await c.post(`/api/v1/people/${p.id}/events`, { kind: 'received_experience_baptism', eventDate: '2026-01-18', salvation: { eventDate: '2025-12-01' } });
		expect(reb.status).toBe(201);
		expect(reb.body.existingBaptism.date).toBe('2026-01-11');
		const got = await rows(p.id);
		expect(got.spiritual.map((s: any) => s.type)).toEqual(['baptism', 'salvation']);
		const ctx = (await c.get(`/api/v1/people/${p.id}/events/context`)).body;
		expect(ctx).toMatchObject({ salvation: { date: '2026-01-04' }, baptismHere: { date: '2026-01-11' } });
	});

	it('checks each record against its own permission, whatever the form sends', async () => {
		const p = await makePerson();
		expect((await peopleOnly.post(`/api/v1/people/${p.id}/events`, { kind: 'saved', eventDate: '2026-03-01' })).status).toBe(403);
		expect((await peopleOnly.post(`/api/v1/people/${p.id}/events`, { kind: 'baptized', eventDate: '2026-03-01' })).status).toBe(403);
		expect((await spiritualOnly.post(`/api/v1/people/${p.id}/events`, { kind: 'received_letter', eventDate: '2026-03-01' })).status).toBe(403);
		expect((await spiritualOnly.post(`/api/v1/people/${p.id}/events`, { kind: 'dismissed_death', eventDate: '2026-03-01' })).status).toBe(403);
		expect((await (await as('deacon')).post(`/api/v1/people/${p.id}/events`, { kind: 'saved', eventDate: '2026-03-01' })).status).toBe(403);
		expect((await spiritualOnly.post(`/api/v1/people/${p.id}/events`, { kind: 'saved', eventDate: '2026-03-01' })).status).toBe(201);
		const ctx = (await peopleOnly.get(`/api/v1/people/${p.id}/events/context`)).body;
		expect(ctx.can).toEqual({ people: true, spiritual: false });
		expect(ctx.salvation).toBeNull(); // no spiritual.view: nothing about salvation reaches them
	});

	it('saves the entry for a people.edit-only user, leaves the baptism for the clerk, and lists them as needing baptism', async () => {
		const p = await makePerson();
		const r = await peopleOnly.post(`/api/v1/people/${p.id}/events`, { kind: 'received_experience_baptism', eventDate: '2026-04-05', baptism: { eventDate: '2026-04-05' }, salvation: { eventDate: '2026-03-01' } });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		expect(r.body.baptismPending).toBe(true);
		expect(await rows(p.id)).toEqual({ events: ['received_experience_baptism'], spiritual: [] });
		const list = (await (await as('clerk')).get('/api/v1/reports/needs-baptism')).body;
		expect(JSON.stringify(list)).toContain(p.id);
	});

	it('records a letter member baptized elsewhere who needs baptism here, and lists them', async () => {
		const p = await makePerson();
		const r = await (await as('clerk')).post(`/api/v1/people/${p.id}/events`, { kind: 'received_letter', eventDate: '2026-05-03', church: 'Example Community Church', baptismElsewhere: { church: 'Example Community Church', accepted: false } });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		expect((await rows(p.id)).spiritual).toEqual([{ type: 'baptism', elsewhere: true, accepted: false }]);
		const list = (await (await as('clerk')).get('/api/v1/reports/needs-baptism')).body;
		expect(JSON.stringify(list)).toContain(p.id);
	});

	it('still respects the church book timeline', async () => {
		const p = await makePerson();
		await addEvent(p.id, 'received_statement', '2020-01-05');
		const r = await (await as('clerk')).post(`/api/v1/people/${p.id}/events`, { kind: 'received_letter', eventDate: '2021-01-03' });
		expect(r.status).toBe(422);
	});

	it('shows the Record an event button to each role exactly when it may record something', async () => {
		const p = await makePerson();
		for (const role of ROLES) {
			const res = await (await as(role)).fetch(`/members/${p.id}`, { headers: { accept: 'text/html' } });
			if (res.status !== 200) continue;
			const html = await res.text();
			const perms = builtinPermissions(role);
			const may = perms.includes('people.edit') || perms.includes('spiritual.edit');
			expect(html.includes('>Record an event</button>'), role).toBe(may);
			const ctx = (await (await as(role)).get(`/api/v1/people/${p.id}/events/context`)).body;
			expect(ctx.can, role).toEqual({ people: perms.includes('people.edit'), spiritual: perms.includes('spiritual.edit') });
		}
	});
});
