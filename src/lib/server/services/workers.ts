/**
 * Visitation workers and teams. A worker is a person in the church book (member or attender) marked as a
 * visitation worker, or a person linked to an active user who has visitation.log. A team is a group of
 * kind "visitation": its members are the workers, its leaders lead the team. Being a worker gives no
 * access to MannaScript by itself.
 */
import { error } from '@sveltejs/kit';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db, schema, type Q } from '../db';
import { requireAny, type Actor } from '../actor';
import { audit } from '../audit';
import { statusSql } from './common';

/** SQL: person alias `p` is a visitation worker. */
export function isWorkerSql() {
	return sql`(p.visitation_worker or exists (
		select 1 from "user" wu join user_role wur on wur.user_id = wu.id join role wr on wr.id = wur.role_id
		where wu.person_id = p.id and wu.active and wu.deleted_at is null and 'visitation.log' = any(wr.permissions)))`;
}

export interface Worker {
	id: string;
	name: string;
	firstName: string;
	phone: string | null;
	email: string | null;
	userId: string | null;
}

/** Everyone who can be assigned a visit or go on one, by name. */
export async function listWorkers(actor: Actor | null): Promise<Worker[]> {
	requireAny(actor, 'visitation.log', 'people.view');
	const rows = await db.execute<{ id: string; first_name: string; last_name: string; preferred_name: string | null; phone: string | null; email: string | null; user_id: string | null }>(sql`
		select p.id, p.first_name, p.last_name, p.preferred_name,
			coalesce(p.worker_phone, p.mobile_phone, h.home_phone) as phone, coalesce(p.worker_email, p.email) as email,
			(select u.id from "user" u where u.person_id = p.id and u.deleted_at is null limit 1) as user_id
		from person p left join household h on h.id = p.household_id
		where p.deleted_at is null and p.deceased_date is null and ${isWorkerSql()}
		order by coalesce(p.preferred_name, p.first_name), p.last_name`);
	return rows.rows.map((r) => ({ id: r.id, name: `${r.preferred_name ?? r.first_name} ${r.last_name}`, firstName: r.preferred_name ?? r.first_name, phone: r.phone, email: r.email, userId: r.user_id }));
}

export interface Team {
	id: string;
	name: string;
	members: { personId: string; name: string; role: string }[];
}

/** Active visitation teams with their current members (people only). */
export async function listTeams(actor: Actor | null): Promise<Team[]> {
	requireAny(actor, 'visitation.log', 'people.view');
	const rows = await db.execute<{ id: string; name: string; members: Team['members'] | null }>(sql`
		select g.id, g.name,
			(select json_agg(json_build_object('personId', p.id, 'name', coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name, 'role', gm.role)
				order by case gm.role when 'leader' then 0 when 'assistant' then 1 else 2 end, p.first_name)
				from group_member gm join person p on p.id = gm.person_id
				where gm.group_id = g.id and gm.left_on is null and p.deleted_at is null) as members
		from "group" g
		where g.kind = 'visitation' and g.active and g.deleted_at is null
		order by g.name`);
	return rows.rows.map((r) => ({ id: r.id, name: r.name, members: r.members ?? [] }));
}

/** The person record linked to this user, if any. */
export async function myPersonId(actor: Actor): Promise<string | null> {
	const [u] = await db.select({ personId: schema.user.personId }).from(schema.user).where(eq(schema.user.id, actor.userId));
	return u?.personId ?? null;
}

/** The visitation teams this user is on: as their linked person, or as the user. */
export async function myTeamIds(actor: Actor): Promise<string[]> {
	const pid = await myPersonId(actor);
	const rows = await db.execute<{ id: string }>(sql`
		select distinct g.id from "group" g join group_member gm on gm.group_id = g.id
		where g.kind = 'visitation' and g.active and g.deleted_at is null and gm.left_on is null
			and (gm.user_id = ${actor.userId} ${pid ? sql`or gm.person_id = ${pid}` : sql``})`);
	return rows.rows.map((r) => r.id);
}

/**
 * An assignment as the forms send it: "person:<id>", "team:<id>", or empty for nobody. Old callers may
 * send a bare person id.
 */
export function parseAssignee(v: string | null | undefined): { personId: string | null; teamId: string | null } | undefined {
	if (v === undefined) return undefined;
	if (!v) return { personId: null, teamId: null };
	const [kind, id] = v.includes(':') ? v.split(':', 2) : ['person', v];
	if (!/^[0-9a-f-]{36}$/i.test(id ?? '')) error(400, 'Choose a visitation worker or a team.');
	if (kind === 'team') return { personId: null, teamId: id };
	if (kind === 'person') return { personId: id, teamId: null };
	error(400, 'Choose a visitation worker or a team.');
}

/**
 * The assignee: any living member or attender (marked a visitation worker if not one yet, needs the
 * actor), or an active visitation team.
 */
export async function checkAssignee(q: Q, a: { personId: string | null; teamId: string | null } | undefined, actor?: Actor) {
	if (!a) return;
	if (a.personId) {
		if (actor) await ensureWorker(q, actor, a.personId);
		else {
			const r = await q.execute(sql`select 1 from person p where p.id = ${a.personId} and ${isAssignableSql()}`);
			if (!r.rows.length) error(400, 'Assign the follow-up to a member or attender, or a team.');
		}
	}
	if (a.teamId) {
		const [g] = await q.select({ id: schema.group.id }).from(schema.group).where(and(eq(schema.group.id, a.teamId), eq(schema.group.kind, 'visitation'), eq(schema.group.active, true), isNull(schema.group.deletedAt)));
		if (!g) error(400, 'Assign the follow-up to a member or attender, or a team.');
	}
}

/** Display names for assignees: person and team ids to names. */
export async function assigneeNames(q: Q, personIds: string[], teamIds: string[]) {
	const out = new Map<string, string>();
	if (personIds.length) {
		const rows = await q.execute<{ id: string; name: string }>(sql`select id, coalesce(preferred_name, first_name) || ' ' || last_name as name from person where id in (${sql.join(personIds.map((i) => sql`${i}::uuid`), sql`, `)})`);
		for (const r of rows.rows) out.set(r.id, r.name);
	}
	if (teamIds.length) {
		const rows = await q.execute<{ id: string; name: string }>(sql`select id, name from "group" where id in (${sql.join(teamIds.map((i) => sql`${i}::uuid`), sql`, `)})`);
		for (const r of rows.rows) out.set(r.id, r.name);
	}
	return out;
}

// ---------------------------------------------------------------------------
// Anyone can be assigned: every living member and attender
// ---------------------------------------------------------------------------

/** SQL: person alias `p` may be assigned a visit (a living member or attender; never a visitor or prospect). */
export function isAssignableSql() {
	return sql`(p.deleted_at is null and p.deceased_date is null and ${statusSql()} in ('member', 'non_resident_member', 'attender'))`;
}

/**
 * Makes sure someone being assigned (or sent a link, or going on a visit) may be, and marks them a
 * visitation worker if they are not one yet, in the caller's transaction, with an audit row, so they
 * show at the top of the list next time. Returns their name.
 */
export async function ensureWorker(q: Q, actor: Actor, personId: string): Promise<string> {
	const rows = await q.execute<{ name: string; worker: boolean; marked: boolean }>(sql`
		select coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as name, ${isWorkerSql()} as worker, p.visitation_worker as marked
		from person p where p.id = ${personId} and ${isAssignableSql()}`);
	const r = rows.rows[0];
	if (!r) error(400, 'Choose a member or attender. Visitors and prospects are not sent on visits.');
	if (!r.worker && !r.marked) {
		await q.execute(sql`update person set visitation_worker = true, updated_at = now() where id = ${personId}`);
		await audit(q, actor, { action: 'update', entity: 'person', entityId: personId, before: { visitationWorker: false }, after: { visitationWorker: true }, meta: { reason: 'assigned a visit' } });
	}
	return r.name;
}

export interface Assignable {
	id: string;
	name: string;
	household: string | null;
	worker: boolean;
}

/**
 * The assign picker: with no search, the visitation workers and team members; with a search, every
 * living member and attender whose name matches, workers first.
 */
export async function searchAssignable(actor: Actor | null, term: string) {
	requireAny(actor, 'visitation.log', 'people.view');
	const t = term.trim();
	const onTeam = sql`exists (select 1 from group_member gm join "group" g on g.id = gm.group_id where gm.person_id = p.id and gm.left_on is null and g.kind = 'visitation' and g.active and g.deleted_at is null)`;
	const match = t.length >= 2 ? personNameMatchSql(t) : sql`(${isWorkerSql()} or ${onTeam})`;
	const rows = await db.execute<{ id: string; name: string; household: string | null; worker: boolean }>(sql`
		select p.id, coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as name, h.name as household, (${isWorkerSql()} or ${onTeam}) as worker
		from person p left join household h on h.id = p.household_id
		where ${isAssignableSql()} and ${match}
		order by 4 desc, coalesce(p.preferred_name, p.first_name), p.last_name
		limit 30`);
	return { workers: rows.rows.filter((r) => r.worker), everyone: rows.rows.filter((r) => !r.worker) };
}

/** Name match for the picker (case- and accent-insensitive once global search lands; until then ILIKE). */
function personNameMatchSql(t: string) {
	const like = `%${t.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
	return sql`((p.first_name || ' ' || p.last_name) ilike ${like} or (coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name) ilike ${like} or p.last_name ilike ${like} or p.preferred_name ilike ${like})`;
}
