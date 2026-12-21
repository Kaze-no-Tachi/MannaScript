/**
 * Account placeholders (people made only to stand in for a user account) stay off every list of people
 * and show only on Settings, Users, where "Link to a real person" merges them away. And the "not
 * contacted" lists: visitors and prospects only; attenders show under "stale" only with a next step or
 * an earlier contact.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { as } from '../helpers/session';
import { q, one, maxAuditId, auditSince } from '../helpers/db';
import { fake, makePerson } from '../helpers/fixtures';
import { systemActor } from '../../src/lib/server/actor';

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

/** A user with a placeholder person, as migration 0019 made them, holding a follow-up and a visit. */
async function userWithPlaceholder() {
	const admin = await as('administrator');
	const last = fake('Placeholdr');
	const u = await admin.post('/api/v1/users', { name: `Pat ${last}`, email: `${last.toLowerCase()}@example.org`, password: 'placeholder-pass-1', roleKeys: ['deacon'] });
	expect(u.status).toBe(201);
	const ph = await one<{ id: string }>(`insert into person (first_name, last_name, non_member_status, visitation_worker, account_placeholder, worker_phone) values ('Pat', $1, 'attender', true, true, '812-555-0101') returning id`, [last]);
	await q(`update "user" set person_id = $1 where id = $2`, [ph.id, u.body.user.id]);
	const followed = await makePerson({ nonMemberStatus: 'visitor', firstVisitDate: '2026-11-01' });
	await q(`update person set follow_up_person_id = $1, follow_up_step = 'Call them' where id = $2`, [ph.id, followed.id]);
	const visit = await one<{ id: string }>(`insert into visit (person_id, visit_date, assigned_person_id, workers) values ($1, current_date, $2, $3) returning id`, [followed.id, ph.id, JSON.stringify([{ personId: ph.id, name: `Pat ${last}` }])]);
	return { userId: u.body.user.id as string, placeholderId: ph.id, last, followedId: followed.id, visitId: visit.id };
}

describe('account placeholders', () => {
	let s: Awaited<ReturnType<typeof userWithPlaceholder>>;
	beforeAll(async () => {
		s = await userWithPlaceholder();
	});

	it('are left out of Visitors, follow-up, People, search, reports and letters', async () => {
		const clerk = await as('clerk');
		for (const query of ['', '?status=attenders', '?filter=not_contacted', '?filter=stale&days=1']) {
			const r = await clerk.get(`/api/v1/visitors${query}`);
			expect(r.status).toBe(200);
			expect(ids(r.body), query).not.toContain(s.placeholderId);
		}
		expect(ids((await clerk.get(`/api/v1/people?q=${s.last}`)).body)).not.toContain(s.placeholderId);
		const search = (await clerk.get(`/api/v1/search?q=${s.last}`)).body;
		expect(JSON.stringify(search)).not.toContain(s.placeholderId);
		const { directory } = await import('../../src/lib/server/services/reports');
		expect((await directory(systemActor(['people.view']), { includeVisitors: true })).map((p: { id: string }) => p.id)).not.toContain(s.placeholderId);
		const pastor = await as('pastor');
		const tpl = (await pastor.get('/api/v1/letters/templates')).body.find((t: { name: string }) => t.name === 'Plain letter');
		const batch = await pastor.post('/api/v1/letters/batches', { templateId: tpl.id, personIds: [s.placeholderId], per: 'person' });
		expect(batch.status).toBe(400);
	});

	it('show on Settings, Users', async () => {
		const { listUsersForPage, getUserDetail } = await import('../../src/lib/server/userAdmin');
		const admin = systemActor(['admin.users']);
		const row = (await listUsersForPage(admin)).users.find((u) => u.id === s.userId);
		expect(row?.placeholder).toBe(true);
		expect((await getUserDetail(admin, s.userId)).account.person?.placeholder).toBe(true);
	});

	it('merge into the real person: assignments move, the user is linked, the placeholder is deleted, all audited', async () => {
		const real = await makePerson({ nonMemberStatus: 'attender', firstName: 'Patricia', lastName: s.last });
		const admin = await as('administrator');
		// Only administrators; never into another placeholder.
		expect((await (await as('clerk')).post(`/api/v1/users/${s.userId}/link-person`, { personId: real.id })).status).toBe(403);
		const other = await one<{ id: string }>(`insert into person (first_name, last_name, account_placeholder) values ('Other', $1, true) returning id`, [fake('Stand')]);
		expect((await admin.post(`/api/v1/users/${s.userId}/link-person`, { personId: other.id })).status).toBe(400);

		const mark = await maxAuditId();
		const r = await admin.post(`/api/v1/users/${s.userId}/link-person`, { personId: real.id });
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		expect((await one(`select person_id from "user" where id = $1`, [s.userId])).person_id).toBe(real.id);
		expect((await one(`select follow_up_person_id from person where id = $1`, [s.followedId])).follow_up_person_id).toBe(real.id);
		const v = await one(`select assigned_person_id, workers from visit where id = $1`, [s.visitId]);
		expect(v.assigned_person_id).toBe(real.id);
		expect(v.workers).toEqual([{ personId: real.id, name: `Pat ${s.last}` }]);
		const merged = await one(`select visitation_worker, worker_phone from person where id = $1`, [real.id]);
		expect(merged).toEqual({ visitation_worker: true, worker_phone: '812-555-0101' });
		expect((await one(`select deleted_at from person where id = $1`, [s.placeholderId])).deleted_at).not.toBeNull();
		const rows = await auditSince(mark);
		const m = rows.find((x) => x.action === 'merge');
		expect(m).toMatchObject({ entity: 'person', entity_id: s.placeholderId });
		expect(m!.after).toMatchObject({ mergedInto: real.id });
		expect(m!.meta.moved).toMatchObject({ 'person.follow_up_person_id': 1, 'visit.assigned_person_id': 1 });
		expect(rows).toHaveLength(1);
		expect(m!.meta).toMatchObject({ userId: s.userId, userPersonAfter: real.id });
		// Done: the account's person is no longer a placeholder.
		expect((await admin.post(`/api/v1/users/${s.userId}/link-person`, { personId: real.id })).status).toBe(400);
	});

	it("migration 0031 marks the people migration 0019 made for users", async () => {
		const p = await one<{ id: string }>(`insert into person (first_name, last_name, non_member_status) values ('Lee', $1, 'attender') returning id`, [fake('Migrated')]);
		await q(`insert into audit_log (user_id, user_name, action, entity, entity_id, meta) values (null, 'migration 0019', 'create', 'person', $1, '{}')`, [p.id]);
		const update = readFileSync('drizzle/0031_account_placeholder.sql', 'utf8').split('--> statement-breakpoint')[1];
		await q(update);
		expect((await one(`select account_placeholder from person where id = $1`, [p.id])).account_placeholder).toBe(true);
	});
});

describe('not contacted: visitors and prospects only', () => {
	it('leaves attenders out of "not contacted"; "stale" takes an attender only with a next step or an earlier contact', async () => {
		const last = fake('Contact');
		const visitor = await makePerson({ lastName: last, nonMemberStatus: 'visitor', firstVisitDate: '2026-10-04' });
		const prospect = await makePerson({ lastName: last, nonMemberStatus: 'prospect', firstVisitDate: '2026-10-04' });
		const quiet = await makePerson({ lastName: last, nonMemberStatus: 'attender', firstVisitDate: '2026-10-04' });
		const withStep = await makePerson({ lastName: last, nonMemberStatus: 'attender', firstVisitDate: '2026-10-04' });
		await q(`update person set follow_up_step = 'Invite to Sunday school' where id = $1`, [withStep.id]);
		const visitedBefore = await makePerson({ lastName: last, nonMemberStatus: 'attender', firstVisitDate: '2026-09-06' });
		await q(`insert into visit (person_id, visit_date) values ($1, '2026-10-11')`, [visitedBefore.id]);
		const clerk = await as('clerk');
		const list = async (query: string) => ids((await clerk.get(`/api/v1/visitors?q=${last}&${query}`)).body);

		const notContacted = await list('filter=not_contacted');
		expect(notContacted).toEqual(expect.arrayContaining([visitor.id, prospect.id]));
		for (const a of [quiet.id, withStep.id]) expect(notContacted).not.toContain(a);

		const stale = await list('filter=stale&days=30');
		expect(stale).toEqual(expect.arrayContaining([visitor.id, prospect.id, withStep.id, visitedBefore.id]));
		expect(stale).not.toContain(quiet.id);
		// The dashboard card and the follow-up page: visitors and prospects only, and the card's count is its list.
		const card = await list('filter=stale&days=30&status=new');
		expect(card.sort()).toEqual([visitor.id, prospect.id].sort());
	});
});
