/**
 * Visitation, Sunday school and pastor emails built from the church's records: "You've been assigned a
 * visit" (batched per worker over 10 minutes) and the Monday digests. Each is optional and follows the
 * church's switch in Settings, Email; digests also follow each person's own opt-out.
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db, schema, type Q } from '../db';
import { config } from '../config';
import { systemActor } from '../actor';
import { today } from '../services/common';
import { emailDef } from './catalog';
import { emailPrefs, isOn } from './prefs';
import { jobQueue, sendEmail } from './send';
import { shortDate } from './define';
import type { AssignedItem, DueItem } from './templates/ministry';

export const ASSIGNMENT_QUEUE = 'assignment-notices';
const BATCH_SECONDS = 600;
const base = () => config.baseUrl.replace(/\/$/, '');
const nameSql = (alias = 'p') => sql.raw(`coalesce(${alias}.preferred_name, ${alias}.first_name) || ' ' || ${alias}.last_name`);

/** A worker: their email for visitation, and their user account if they have one (for My visits). */
async function workerContact(personId: string) {
	const r = await db.execute<{ first: string; email: string | null; user_id: string | null }>(sql`
		select coalesce(p.preferred_name, p.first_name) as first, nullif(trim(coalesce(p.worker_email, p.email)), '') as email,
			(select u.id from "user" u where u.person_id = p.id and u.active and u.deleted_at is null limit 1) as user_id
		from person p where p.id = ${personId} and p.deleted_at is null`);
	return r.rows[0] ?? null;
}

// ---------------------------------------------------------------------------
// "You've been assigned a visit"
// ---------------------------------------------------------------------------

/**
 * Notes follow-ups just assigned to a worker, inside the caller's transaction. The email goes 10 minutes
 * later and covers every assignment made to that worker in between. Nothing is noted for a worker who
 * assigned it to themselves, or when the email is off.
 */
export async function noteAssignments(q: Q, workerPersonId: string | null, personIds: string[], step: string | null, byPersonId: string | null) {
	if (!workerPersonId || !personIds.length || workerPersonId === byPersonId) return;
	if (!isOn(emailDef('visit_assigned'), await emailPrefs())) return;
	await q.insert(schema.assignmentNotice).values(personIds.map((personId) => ({ workerPersonId, personId, step })));
	const queue = jobQueue();
	if (queue) await queue.send(ASSIGNMENT_QUEUE, { workerPersonId }, { startAfter: BATCH_SECONDS });
	// Without the job runner (tests, JOBS_ENABLED=false) send shortly, after the caller's transaction.
	else setTimeout(() => void flushAssignmentNotices(workerPersonId).catch(() => null), 1500);
}

/** Sends one email for the worker's unsent assignments. */
export async function flushAssignmentNotices(workerPersonId: string) {
	const pending = await db.execute<{ id: string; person: string; step: string | null }>(sql`
		select n.id, ${nameSql()} as person, n.step from assignment_notice n join person p on p.id = n.person_id
		where n.worker_person_id = ${workerPersonId} and n.sent_at is null and p.deleted_at is null and p.follow_up_person_id = ${workerPersonId}
		order by n.created_at`);
	const all = await db.select({ id: schema.assignmentNotice.id }).from(schema.assignmentNotice).where(and(eq(schema.assignmentNotice.workerPersonId, workerPersonId), isNull(schema.assignmentNotice.sentAt)));
	if (!all.length) return { sent: false };
	// Mark them all (including ones reassigned since), so each assignment is told at most once.
	await db.update(schema.assignmentNotice).set({ sentAt: new Date() }).where(inArray(schema.assignmentNotice.id, all.map((r) => r.id)));
	const w = await workerContact(workerPersonId);
	if (!w?.email || !pending.rows.length) return { sent: false };
	const items: AssignedItem[] = pending.rows.map((r) => ({ person: r.person, step: r.step }));
	const r = await sendEmail({
		key: 'visit_assigned',
		to: w.email,
		recipient: w.user_id ? `user:${w.user_id}` : `person:${workerPersonId}`,
		params: { name: w.first, items, url: w.user_id ? `${base()}/visits/mine` : null }
	});
	return { sent: r.ok };
}

// ---------------------------------------------------------------------------
// Monday digests
// ---------------------------------------------------------------------------

/** Follow-ups due this week (through Sunday) or overdue, one email per worker with an email. */
export async function sendFollowUpsDue(now = today()) {
	if (!isOn(emailDef('follow_ups_due'), await emailPrefs())) return { sent: 0, off: true };
	const end = addDays(now, 6);
	const rows = await db.execute<{ worker: string; person: string; step: string | null; due: string | null }>(sql`
		select p.follow_up_person_id as worker, ${nameSql()} as person, p.follow_up_step as step, p.follow_up_due::text as due
		from person p where p.deleted_at is null and p.follow_up_person_id is not null and p.follow_up_due is not null and p.follow_up_due <= ${end}::date
		order by p.follow_up_due, 2`);
	const byWorker = new Map<string, DueItem[]>();
	for (const r of rows.rows) {
		const list = byWorker.get(r.worker) ?? [];
		list.push({ person: r.person, step: r.step, due: r.due, overdue: Boolean(r.due && r.due < now) });
		byWorker.set(r.worker, list);
	}
	let sent = 0;
	for (const [workerId, items] of byWorker) {
		const w = await workerContact(workerId);
		if (!w?.email) continue;
		const r = await sendEmail({ key: 'follow_ups_due', to: w.email, recipient: w.user_id ? `user:${w.user_id}` : `person:${workerId}`, params: { name: w.first, items, url: w.user_id ? `${base()}/visits/mine` : null } });
		if (r.ok) sent++;
	}
	return { sent };
}

/** Missing lately: to each teacher of each class, the students who missed the last Sundays in a row. */
export async function sendMissingLately() {
	if (!isOn(emailDef('missing_lately'), await emailPrefs())) return { sent: 0, off: true };
	const { classRoll } = await import('../services/sundaySchool');
	const office = systemActor(['ss.edit']);
	const classes = await db.execute<{ id: string }>(sql`select id from "group" where kind = 'class' and active and deleted_at is null`);
	let sent = 0;
	for (const c of classes.rows) {
		const roll = await classRoll(office, c.id);
		if (!roll.missing.length) continue;
		// The class's teachers (not substitutes): church-book people, or users without a church-book record.
		const teachers = await db.execute<{ person_id: string | null; first: string | null; email: string | null; user_id: string | null }>(sql`
			select p.id as person_id, coalesce(p.preferred_name, p.first_name, split_part(u.name, ' ', 1)) as first, nullif(trim(coalesce(u.email, p.email)), '') as email, u.id as user_id
			from group_member gm left join person p on p.id = gm.person_id and p.deleted_at is null
			left join "user" u on (u.id = gm.user_id or (gm.person_id is not null and u.person_id = gm.person_id)) and u.active and u.deleted_at is null
			where gm.group_id = ${c.id} and gm.role = 'leader' and not gm.substitute and gm.left_on is null
				and (p.id is not null or u.id is not null)`);
		for (const t of teachers.rows) {
			if (!t.email || (!t.user_id && !t.person_id)) continue;
			const r = await sendEmail({
				key: 'missing_lately',
				to: t.email,
				recipient: t.user_id ? `user:${t.user_id}` : `person:${t.person_id}`,
				params: { name: t.first ?? 'Teacher', className: roll.class.name, weeks: roll.absentWeeks, students: roll.missing.map((m) => ({ name: m.name, lastPresent: m.lastPresent })), url: `${base()}/sunday-school/my-class` }
			});
			if (r.ok) sent++;
		}
	}
	return { sent };
}

/** The weekly summary for the pastor (or the roles chosen in Settings, Email). Counts and names only. */
export async function weeklySummaryData(now = today()) {
	const sunday = lastSunday(now);
	const weekStart = addDays(sunday, -6);
	const services = await db.execute<{ name: string; total: number }>(sql`
		select coalesce(s.name, c.special_name) as name, c.total from service_count c left join service s on s.id = c.service_id
		where c.count_date = ${sunday}::date order by s.sort_order nulls last, s.time, 1`);
	const visitors = await db.execute<{ name: string }>(sql`select ${nameSql()} as name from person p where p.deleted_at is null and p.first_visit_date between ${weekStart}::date and ${sunday}::date order by p.last_name, 1`);
	const spiritual = await db.execute<{ type: string; name: string }>(sql`
		select r.type, ${nameSql()} as name from spiritual_record r join person p on p.id = r.person_id
		where r.deleted_at is null and p.deleted_at is null and r.created_at > now() - interval '7 days' order by r.type, 2`);
	const [overdue] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from person p where p.deleted_at is null and p.follow_up_due < ${now}::date and (p.follow_up_person_id is not null or p.follow_up_team_id is not null)`)).rows;
	const end = addDays(now, 6);
	const days = await db.execute<{ kind: string; name: string; md: string }>(sql`
		select 'birthday' as kind, ${nameSql()} as name, to_char(p.birth_date, 'MM-DD') as md from person p
		where p.deleted_at is null and p.deceased_date is null and p.birth_date is not null and to_char(p.birth_date, 'MM-DD') in (${sql.join(daysBetween(now, end).map((d) => sql`${d.slice(5)}`), sql`, `)})
		union all
		select 'anniversary', ${nameSql()}, to_char(p.wedding_date, 'MM-DD') from person p
		where p.deleted_at is null and p.deceased_date is null and p.wedding_date is not null and to_char(p.wedding_date, 'MM-DD') in (${sql.join(daysBetween(now, end).map((d) => sql`${d.slice(5)}`), sql`, `)})
		order by 3, 2`);
	const weekday = (md: string) => {
		const d = daysBetween(now, end).find((x) => x.slice(5) === md)!;
		return new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
	};
	return {
		sunday: shortDate(sunday),
		services: services.rows.map((r) => [r.name, String(r.total)] as [string, string]),
		visitors: visitors.rows.map((r) => r.name),
		salvations: spiritual.rows.filter((r) => r.type === 'salvation').map((r) => r.name),
		baptisms: spiritual.rows.filter((r) => r.type === 'baptism').map((r) => r.name),
		overdue: overdue.n,
		birthdays: days.rows.filter((r) => r.kind === 'birthday').map((r) => `${r.name} (${weekday(r.md)})`),
		anniversaries: days.rows.filter((r) => r.kind === 'anniversary').map((r) => `${r.name} (${weekday(r.md)})`),
		url: `${base()}/`
	};
}

export async function sendWeeklySummary(now = today()) {
	const prefs = await emailPrefs();
	if (!isOn(emailDef('weekly_summary'), prefs) || !prefs.weeklySummaryRoles.length) return { sent: 0, off: true };
	const readers = await db.execute<{ id: string; name: string; email: string }>(sql`
		select distinct u.id, u.name, u.email from "user" u join user_role ur on ur.user_id = u.id join role r on r.id = ur.role_id
		where u.active and u.deleted_at is null and r.key in (${sql.join(prefs.weeklySummaryRoles.map((k) => sql`${k}`), sql`, `)})`);
	if (!readers.rows.length) return { sent: 0 };
	const data = await weeklySummaryData(now);
	let sent = 0;
	for (const u of readers.rows) {
		const r = await sendEmail({ key: 'weekly_summary', to: u.email, recipient: `user:${u.id}`, params: { name: u.name, ...data } });
		if (r.ok) sent++;
	}
	return { sent };
}

export async function sendMondayDigests() {
	return { followUpsDue: await sendFollowUpsDue(), missingLately: await sendMissingLately(), weeklySummary: await sendWeeklySummary() };
}

// ---------------------------------------------------------------------------
// Dates (ISO strings)
// ---------------------------------------------------------------------------

function addDays(iso: string, n: number) {
	const d = new Date(`${iso}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}
function lastSunday(iso: string) {
	const dow = new Date(`${iso}T12:00:00Z`).getUTCDay();
	return addDays(iso, dow === 0 ? -7 : -dow);
}
function daysBetween(from: string, to: string) {
	const out: string[] = [];
	for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
	return out;
}
