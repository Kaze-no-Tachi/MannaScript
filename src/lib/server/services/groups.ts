/**
 * Groups: Sunday school classes, ministries, committees and teams.
 *
 * Who may do what:
 * - groups.view sees every group; groups.edit changes any group.
 * - Sunday school permissions keep working for classes: ss.view sees classes, ss.edit changes them.
 * - A group's leaders and assistants (as their user account, or the person it is linked to) see their
 *   own groups and take attendance in them (the teacher rule, now for any group).
 * Leaving a group end-dates the row, so history is kept. Every change writes one audit row.
 *
 * Sunday school classes are groups of kind "class" but live in their own section (/sunday-school, see
 * services/sundaySchool.ts): the Groups list leaves them out unless asked for kind "class".
 */
import { error } from '@sveltejs/kit';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { GROUP_KINDS, GROUP_ROLES } from '../db/schema';
import { audit } from '../audit';
import { can, ledGroupIds, requireAny, type Actor } from '../actor';
import { isoDate, optDate, optText, today } from './common';

export type Group = typeof schema.group.$inferSelect;

export const KIND_LABEL: Record<(typeof GROUP_KINDS)[number], string> = { class: 'Sunday school class', ministry: 'Ministry', committee: 'Committee', team: 'Team', visitation: 'Visitation team', other: 'Other' };
export const DEFAULT_ROLE_LABELS: Record<(typeof GROUP_ROLES)[number], string> = { leader: 'Leader', assistant: 'Assistant', member: 'Member' };

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------

const ANY_GROUP_PERM = ['groups.view', 'groups.edit', 'ss.view', 'ss.edit', 'ss.class'] as const;

function canSeeKind(a: Actor, kind: string) {
	return can(a, 'groups.view') || (kind === 'class' && can(a, 'ss.view'));
}
function canEditKind(a: Actor, kind: string) {
	return can(a, 'groups.edit') || (kind === 'class' && can(a, 'ss.edit'));
}

async function loadGroup(q: Q, a: Actor, id: string, need: 'see' | 'edit' | 'attendance' = 'see') {
	if (!z.string().uuid().safeParse(id).success) error(404, 'Group not found.');
	const [g] = await q.select().from(schema.group).where(and(eq(schema.group.id, id), isNull(schema.group.deletedAt)));
	if (!g) error(404, 'Group not found.');
	const leads = (await ledGroupIds(a)).includes(g.id);
	if (!canSeeKind(a, g.kind) && !leads) error(404, 'Group not found.');
	if (need === 'edit' && !canEditKind(a, g.kind)) error(403, 'Your role cannot change this group.');
	if (need === 'attendance' && !canEditKind(a, g.kind) && !leads) error(403, 'Only the group’s leaders and those who manage groups take attendance.');
	return { g, leads };
}

// ---------------------------------------------------------------------------
// Settings: what the church calls the roles
// ---------------------------------------------------------------------------

const roleLabelsSchema = z.object({ leader: z.string().trim().min(1).max(40), assistant: z.string().trim().min(1).max(40), member: z.string().trim().min(1).max(40) });

export async function roleLabels(q: Q = db) {
	const [row] = await q.select().from(schema.setting).where(eq(schema.setting.key, 'groups'));
	return { ...DEFAULT_ROLE_LABELS, ...((row?.value as { roleLabels?: Record<string, string> } | undefined)?.roleLabels ?? {}) };
}

export async function updateRoleLabels(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'groups.edit');
	const after = roleLabelsSchema.parse(input);
	const before = await roleLabels();
	await db.transaction(async (tx) => {
		await tx.insert(schema.setting).values({ key: 'groups', value: { roleLabels: after } }).onConflictDoUpdate({ target: schema.setting.key, set: { value: { roleLabels: after }, updatedAt: sql`now()` } });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'groups', before: { roleLabels: before }, after: { roleLabels: after } });
	});
	return after;
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

export const groupSchema = z.object({
	name: z.string().trim().min(1, 'Name the group.').max(120),
	kind: z.enum(GROUP_KINDS).default('other'),
	description: optText(1000),
	meetingDay: optText(60),
	meetingTime: optText(60),
	takesAttendance: z.boolean().optional(),
	active: z.boolean().optional(),
	// Sunday school classes only (ignored for other kinds): department, the rules promotion uses, room.
	departmentId: z.preprocess((v) => (v === '' ? null : v), z.string().uuid().nullable()).optional(),
	ageMin: classInt(0, 120),
	ageMax: classInt(0, 120),
	gradeMin: classInt(-1, 13),
	gradeMax: classInt(-1, 13),
	gender: z.preprocess((v) => (v === '' ? null : v), z.enum(['male', 'female']).nullable()).optional(),
	room: optText(80)
});

function classInt(min: number, max: number) {
	return z.preprocess((v) => (v === '' ? null : v), z.coerce.number().int().min(min).max(max).nullable()).optional();
}

const CLASS_FIELDS = ['departmentId', 'ageMin', 'ageMax', 'gradeMin', 'gradeMax', 'gender', 'room'] as const;

/** Class-only fields are kept for classes and dropped for every other kind. */
async function classFields<T extends Record<string, unknown>>(q: Q, d: T, kind: string): Promise<T> {
	if (kind !== 'class') {
		const out = { ...d };
		for (const k of CLASS_FIELDS) delete out[k];
		return out;
	}
	if (d.departmentId) {
		const [dep] = await q.select({ id: schema.ssDepartment.id }).from(schema.ssDepartment).where(eq(schema.ssDepartment.id, d.departmentId as string));
		if (!dep) error(400, 'That department does not exist.');
	}
	return d;
}

/** Groups the actor may see. Classes only when asked for (kind "class"): they have their own section. */
export async function listGroups(actor: Actor | null, opts: { kind?: string; q?: string } = {}) {
	const a = requireAny(actor, ...ANY_GROUP_PERM);
	const led = await ledGroupIds(a);
	const like = opts.q?.trim() ? `%${opts.q.trim()}%` : null;
	const rows = await db.execute<{ id: string; name: string; kind: string; meeting_day: string | null; meeting_time: string | null; active: boolean; takes_attendance: boolean; members: number; leaders: string | null }>(sql`
		select g.id, g.name, g.kind, g.meeting_day, g.meeting_time, g.active, g.takes_attendance,
			(select count(*)::int from group_member m where m.group_id = g.id and m.left_on is null and m.role = 'member') as members,
			(select string_agg(coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name, ', ' order by p.last_name)
				from group_member m left join person p on p.id = m.person_id where m.group_id = g.id and m.left_on is null and m.role = 'leader' and p.id is not null) as leaders
		from "group" g
		where g.deleted_at is null
			${opts.kind ? sql`and g.kind = ${opts.kind}` : sql`and g.kind <> 'class'`}
			${like ? sql`and g.name ilike ${like}` : sql``}
		order by g.active desc, g.kind, g.name`);
	return rows.rows
		.filter((g) => canSeeKind(a, g.kind) || led.includes(g.id))
		.map((g) => ({ id: g.id, name: g.name, kind: g.kind, meetingDay: g.meeting_day, meetingTime: g.meeting_time, active: g.active, takesAttendance: g.takes_attendance, members: g.members, leaders: g.leaders }));
}

export async function createGroup(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'groups.edit', 'ss.edit');
	const d = groupSchema.parse(input);
	if (!canEditKind(a, d.kind)) error(403, 'Your role can add Sunday school classes only.');
	return db.transaction(async (tx) => {
		const values = await classFields(tx, d, d.kind);
		const [row] = await tx.insert(schema.group).values({ ...values, takesAttendance: d.takesAttendance ?? d.kind === 'class' }).returning();
		await audit(tx, a, { action: 'create', entity: 'group', entityId: row.id, after: row });
		return row;
	});
}

export async function updateGroup(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, ...ANY_GROUP_PERM);
	return db.transaction(async (tx) => {
		const { g: before } = await loadGroup(tx, a, id, 'edit');
		const d = groupSchema.partial().parse(input);
		if (d.kind && !canEditKind(a, d.kind)) error(403, 'Your role can keep Sunday school classes only.');
		const values = await classFields(tx, d, d.kind ?? before.kind);
		const [after] = await tx.update(schema.group).set({ ...values, updatedAt: new Date() }).where(eq(schema.group.id, id)).returning();
		await audit(tx, a, { action: 'update', entity: 'group', entityId: id, before, after });
		return after;
	});
}

export async function deleteGroup(actor: Actor | null, id: string) {
	const a = requireAny(actor, ...ANY_GROUP_PERM);
	return db.transaction(async (tx) => {
		const { g: before } = await loadGroup(tx, a, id, 'edit');
		const [after] = await tx.update(schema.group).set({ deletedAt: new Date(), active: false }).where(eq(schema.group.id, id)).returning();
		await audit(tx, a, { action: 'delete', entity: 'group', entityId: id, before, after });
		return { ok: true };
	});
}

type MemberRow = { id: string; person_id: string | null; user_id: string | null; role: string; substitute: boolean; joined_on: string | null; left_on: string | null; first_name: string | null; last_name: string | null; preferred_name: string | null; user_name: string | null; mobile_phone: string | null; email: string | null; birth_date: string | null; photo_key: string | null; household_name: string | null };

async function members(q: Q, groupId: string) {
	const rows = await q.execute<MemberRow>(sql`
		select m.id, m.person_id, m.user_id, m.role, m.substitute, m.joined_on, m.left_on, p.first_name, p.last_name, p.preferred_name, u.name as user_name,
			p.mobile_phone, p.email, p.birth_date, p.photo_key, h.name as household_name
		from group_member m left join person p on p.id = m.person_id and p.deleted_at is null
		left join "user" u on u.id = m.user_id
		left join household h on h.id = p.household_id
		where m.group_id = ${groupId}
		order by case m.role when 'leader' then 0 when 'assistant' then 1 else 2 end, p.last_name nulls last, p.first_name`);
	return rows.rows.map((r) => ({
		id: r.id,
		personId: r.person_id,
		userId: r.user_id,
		name: r.first_name ? `${r.preferred_name ?? r.first_name} ${r.last_name}` : (r.user_name ?? 'Unknown'),
		lastName: r.last_name ?? '',
		role: r.role,
		substitute: r.substitute,
		joinedOn: r.joined_on,
		leftOn: r.left_on,
		phone: r.mobile_phone,
		email: r.email,
		birthDate: r.birth_date,
		photoKey: r.photo_key,
		household: r.household_name
	}));
}

export async function getGroup(actor: Actor | null, id: string) {
	const a = requireAny(actor, ...ANY_GROUP_PERM);
	const { g, leads } = await loadGroup(db, a, id);
	const all = await members(db, id);
	const now = today();
	// A substitute's row carries the dates they fill in: current or coming, not former, until it ends.
	const sub = (m: (typeof all)[number]) => m.substitute && (!m.leftOn || m.leftOn >= now);
	const dates = await db.execute<{ d: string; present: number }>(sql`
		select meeting_date as d, count(*) filter (where present)::int as present from group_attendance where group_id = ${id} group by meeting_date order by meeting_date desc limit 12`);
	return {
		group: g,
		kindLabel: KIND_LABEL[g.kind as keyof typeof KIND_LABEL] ?? g.kind,
		roleLabels: await roleLabels(),
		leaders: all.filter((m) => !m.leftOn && m.role !== 'member' && !m.substitute),
		substitutes: all.filter(sub),
		members: all.filter((m) => !m.leftOn && m.role === 'member'),
		former: all.filter((m) => m.leftOn && !sub(m)),
		attendance: dates.rows.map((r) => ({ date: r.d, present: r.present })),
		can: { edit: canEditKind(a, g.kind), attendance: g.takesAttendance && (canEditKind(a, g.kind) || leads) }
	};
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

export const memberSchema = z.object({
	personId: z.string().uuid('Pick the person.'),
	role: z.enum(GROUP_ROLES).default('member'),
	joinedOn: optDate,
	/** A substitute teacher (classes only): an assistant for the dates given (joinedOn to leftOn). */
	substitute: z.boolean().optional(),
	leftOn: optDate
});

export async function addMember(actor: Actor | null, groupId: string, input: unknown) {
	const a = requireAny(actor, ...ANY_GROUP_PERM);
	return db.transaction(async (tx) => {
		await loadGroup(tx, a, groupId, 'edit');
		const d = memberSchema.parse(input);
		if (d.substitute) {
			const [g] = await tx.select({ kind: schema.group.kind }).from(schema.group).where(eq(schema.group.id, groupId));
			if (g?.kind !== 'class') error(400, 'Only Sunday school classes have substitutes.');
			if (!d.joinedOn || !d.leftOn) error(400, 'Enter the first and last Sunday they fill in.');
			if (d.leftOn < d.joinedOn) error(400, 'The last Sunday is before the first.');
		}
		const [p] = await tx.select({ id: schema.person.id }).from(schema.person).where(and(eq(schema.person.id, d.personId), isNull(schema.person.deletedAt)));
		if (!p) error(404, 'Person not found.');
		const [dupe] = d.substitute ? [] : await tx.select({ id: schema.groupMember.id }).from(schema.groupMember).where(and(eq(schema.groupMember.groupId, groupId), eq(schema.groupMember.personId, d.personId), isNull(schema.groupMember.leftOn)));
		if (dupe) error(409, 'Already in this group.');
		const [row] = await tx
			.insert(schema.groupMember)
			.values(d.substitute ? { groupId, personId: d.personId, role: 'assistant', substitute: true, joinedOn: d.joinedOn, leftOn: d.leftOn } : { groupId, personId: d.personId, role: d.role, joinedOn: d.joinedOn ?? today() })
			.returning();
		await audit(tx, a, { action: 'create', entity: 'group_member', entityId: row.id, after: row, meta: { groupId } });
		return row;
	});
}

export const memberUpdateSchema = z.object({ role: z.enum(GROUP_ROLES).optional(), leftOn: optDate });

/** Change a member's role, or end their membership (leftOn). Rows are never deleted. */
export async function updateMember(actor: Actor | null, memberId: string, input: unknown) {
	const a = requireAny(actor, ...ANY_GROUP_PERM);
	const d = memberUpdateSchema.parse(input);
	if (!z.string().uuid().safeParse(memberId).success) error(404, 'Not found.');
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.groupMember).where(eq(schema.groupMember.id, memberId));
		if (!before) error(404, 'Not found.');
		await loadGroup(tx, a, before.groupId, 'edit');
		// A substitute's end date can still be moved (or set to today) until it has passed.
		if (before.leftOn && !(before.substitute && before.leftOn >= today())) error(409, 'This person has already left the group.');
		const [after] = await tx.update(schema.groupMember).set({ ...(d.role ? { role: d.role } : {}), ...(d.leftOn !== undefined ? { leftOn: d.leftOn } : {}) }).where(eq(schema.groupMember.id, memberId)).returning();
		await audit(tx, a, { action: d.leftOn ? 'delete' : 'update', entity: 'group_member', entityId: memberId, before, after, meta: { groupId: before.groupId } });
		return after;
	});
}

/** The groups a person is in now (only groups the actor may see). */
export async function personGroups(actor: Actor | null, personIds: string[]) {
	const a = requireAny(actor, 'people.view', 'people.class');
	if (!personIds.length) return [];
	const led = await ledGroupIds(a);
	const rows = await db.execute<{ id: string; name: string; kind: string; role: string; person_id: string }>(sql`
		select g.id, g.name, g.kind, m.role, m.person_id from group_member m join "group" g on g.id = m.group_id
		where g.deleted_at is null and m.left_on is null and m.person_id in (${sql.join(personIds.map((p) => sql`${p}`), sql`, `)})
		order by g.name`);
	return rows.rows.filter((g) => canSeeKind(a, g.kind) || led.includes(g.id)).map((g) => ({ id: g.id, name: g.name, kind: g.kind, role: g.role, personId: g.person_id }));
}

// ---------------------------------------------------------------------------
// Attendance
// ---------------------------------------------------------------------------

export async function getAttendance(actor: Actor | null, groupId: string, date: string) {
	const a = requireAny(actor, ...ANY_GROUP_PERM);
	const { g } = await loadGroup(db, a, groupId, 'attendance');
	if (!g.takesAttendance) error(409, 'This group does not take attendance.');
	const day = isoDate.parse(date);
	const people = (await members(db, groupId)).filter((m) => m.personId && (!m.leftOn || m.leftOn >= day) && (!m.joinedOn || m.joinedOn <= day));
	const marked = await db.select().from(schema.groupAttendance).where(and(eq(schema.groupAttendance.groupId, groupId), eq(schema.groupAttendance.meetingDate, day)));
	return { date: day, recorded: marked.length > 0, people: people.map((p) => ({ personId: p.personId!, name: p.name, role: p.role, present: marked.find((m) => m.personId === p.personId)?.present ?? false })) };
}

export const attendanceSchema = z.object({ date: isoDate, present: z.array(z.string().uuid()).max(500) });

/** Saves one meeting: everyone in the group that day, present or not. One audit row per save. */
export async function saveAttendance(actor: Actor | null, groupId: string, input: unknown) {
	const a = requireAny(actor, ...ANY_GROUP_PERM);
	return db.transaction(async (tx) => {
		const { g } = await loadGroup(tx, a, groupId, 'attendance');
		const d = attendanceSchema.parse(input);
		if (!g.takesAttendance) error(409, 'This group does not take attendance.');
		const roster = (await members(tx, groupId)).filter((m) => m.personId && (!m.leftOn || m.leftOn >= d.date)).map((m) => m.personId!);
		const unknown = d.present.filter((p) => !roster.includes(p));
		if (unknown.length) error(400, 'Someone marked present is not in this group.');
		const before = await tx.select().from(schema.groupAttendance).where(and(eq(schema.groupAttendance.groupId, groupId), eq(schema.groupAttendance.meetingDate, d.date)));
		await tx.delete(schema.groupAttendance).where(and(eq(schema.groupAttendance.groupId, groupId), eq(schema.groupAttendance.meetingDate, d.date)));
		if (roster.length) await tx.insert(schema.groupAttendance).values(roster.map((personId) => ({ groupId, personId, meetingDate: d.date, present: d.present.includes(personId), recordedBy: a.userId })));
		await audit(tx, a, { action: 'update', entity: 'group_attendance', entityId: `${groupId}:${d.date}`, before: { present: before.filter((b) => b.present).map((b) => b.personId) }, after: { present: d.present }, meta: { groupId, date: d.date } });
		return { date: d.date, present: d.present.length, of: roster.length };
	});
}

// ---------------------------------------------------------------------------
// Roster, emails and CSV
// ---------------------------------------------------------------------------

export async function roster(actor: Actor | null, groupId: string) {
	const a = requireAny(actor, ...ANY_GROUP_PERM);
	const { g } = await loadGroup(db, a, groupId);
	const all = (await members(db, groupId)).filter((m) => !m.leftOn);
	return { group: g, kindLabel: KIND_LABEL[g.kind as keyof typeof KIND_LABEL] ?? g.kind, roleLabels: await roleLabels(), people: all };
}

export async function groupEmails(actor: Actor | null, groupId: string) {
	const r = await roster(actor, groupId);
	return { emails: [...new Set(r.people.map((p) => p.email).filter((e): e is string => Boolean(e)))], without: r.people.filter((p) => !p.email && p.personId).map((p) => p.name) };
}

const csvCell = (v: unknown) => {
	const s = v === null || v === undefined ? '' : String(v);
	// Neutralize spreadsheet formulas, then quote.
	const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
	return `"${safe.replace(/"/g, '""')}"`;
};

export async function rosterCsv(actor: Actor | null, groupId: string) {
	const a = requireAny(actor, ...ANY_GROUP_PERM);
	const r = await roster(a, groupId);
	const lines = [['Name', 'Role', 'Household', 'Mobile phone', 'Email', 'Joined'].map(csvCell).join(',')];
	for (const p of r.people) lines.push([p.name, r.roleLabels[p.role as keyof typeof r.roleLabels] ?? p.role, p.household, p.phone, p.email, p.joinedOn].map(csvCell).join(','));
	await audit(db, a, { action: 'export', entity: 'group', entityId: groupId, meta: { rows: r.people.length } });
	return { csv: lines.join('\r\n') + '\r\n', fileName: `${r.group.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-roster.csv` };
}
