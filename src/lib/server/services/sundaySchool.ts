/**
 * Sunday school: departments, classes (groups of kind "class"), the weekly class report, absentees,
 * promotion Sunday, and the Sunday school report.
 *
 * Who may do what:
 * - ss.view sees the classes, the report and the "Not in a class" lists.
 * - ss.edit (the superintendent) changes departments and classes, reports for any class on any past date,
 *   and runs promotion.
 * - ss.class (a teacher) reports for the classes they teach, help in or substitute in, for today and the
 *   14 days before.
 * - A pass (a teacher's phone, see passes.md) does the same as a teacher, for the same classes. The class
 *   roll and report functions take `who`: a signed-in Actor or a PassIdentity.
 *
 * The class offering is for the report only. Nothing here creates gifts: the money is counted with the
 * church offering.
 */
import { error } from '@sveltejs/kit';
import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { can, canAny, ledGroupIds, requireAny, type Actor } from '../actor';
import { isoDate, optText, today } from './common';
import { ensureWorker, isAssignableSql } from './workers';
import { noteAssignments } from '../email/digests';
import { fold } from '#lib/searchQuery';
import {
	AUDIENCES,
	addDays,
	ageOn,
	audienceFor,
	firstSundayOfSeptember,
	gradeLabel,
	gradeOn,
	isMissing,
	lastSundays,
	propose,
	sameSundayLastYear,
	schoolYearOf,
	sundayOnOrBefore,
	withinTeacherWindow,
	type Audience,
	type ClassForPromotion
} from '#lib/sundaySchool';

// ---------------------------------------------------------------------------
// Who is acting: a signed-in user, or a pass (a teacher's phone, no user account)
// ---------------------------------------------------------------------------

/** A pass: a phone signed in once by email for one person in the church book. */
export interface PassIdentity {
	personId: string;
	passDeviceId: string;
	/** The person's name, for "Entered by". */
	name: string;
	/** The device label, such as "iPhone, Safari". */
	device: string;
	ip: string | null;
}
export type Who = Actor | PassIdentity;

export const isPass = (w: Who | null | undefined): w is PassIdentity => Boolean(w && 'passDeviceId' in w);

/** What audit() records as the actor. A pass has no user id: its name says it came from a pass. */
function auditor(w: Who) {
	return isPass(w) ? { userId: '', name: `${w.name} (pass, ${w.device})`, ip: w.ip } : w;
}
/** Audit meta for a pass: classId lets Settings › Passes flag a pass used for more than one class. */
function passMeta(w: Who, classId: string) {
	return isPass(w) ? { source: 'pass', personId: w.personId, passDeviceId: w.passDeviceId, device: w.device, classId } : {};
}

const uuid = z.string().uuid();
const name = (alias = 'p') => sql.raw(`coalesce(${alias}.preferred_name, ${alias}.first_name) || ' ' || ${alias}.last_name`);

// ---------------------------------------------------------------------------
// Settings: promotion Sunday and the absentee rule
// ---------------------------------------------------------------------------

export const ssSettingsSchema = z.object({
	/** Promotion Sunday. Empty means the first Sunday of September of the current year. */
	promotionDate: z.preprocess((v) => (v === '' ? null : v), isoDate.nullable()).default(null),
	/** Sundays in a row a student may miss before they show on "Missing lately". */
	absentWeeks: z.coerce.number().int().min(1, 'Use at least 1 Sunday.').max(12, 'Use at most 12 Sundays.').default(3)
});
export type SsSettings = z.infer<typeof ssSettingsSchema>;

export async function ssSettings(q: Q = db): Promise<SsSettings> {
	const [row] = await q.select().from(schema.setting).where(eq(schema.setting.key, 'sundaySchool'));
	return ssSettingsSchema.parse(row?.value ?? {});
}

/** The promotion date in effect: the one set, or the first Sunday of September this year. */
export function promotionDateOf(s: SsSettings, now = today()) {
	return s.promotionDate ?? firstSundayOfSeptember(Number(now.slice(0, 4)));
}

export async function getSsSettings(actor: Actor | null) {
	requireAny(actor, 'ss.view', 'ss.edit', 'admin.settings');
	const s = await ssSettings();
	return { ...s, promotionDateInEffect: promotionDateOf(s) };
}

export async function updateSsSettings(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'admin.settings', 'ss.edit');
	const before = await ssSettings();
	const after = ssSettingsSchema.parse({ ...before, ...(input as object) });
	await db.transaction(async (tx) => {
		await tx.insert(schema.setting).values({ key: 'sundaySchool', value: after }).onConflictDoUpdate({ target: schema.setting.key, set: { value: after, updatedAt: sql`now()` } });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'sundaySchool', before, after });
	});
	return { ...after, promotionDateInEffect: promotionDateOf(after) };
}

// ---------------------------------------------------------------------------
// Departments
// ---------------------------------------------------------------------------

const optInt = (min: number, max: number) => z.preprocess((v) => (v === '' || v === undefined ? null : v), z.coerce.number().int().min(min).max(max).nullable()).optional();

export const departmentSchema = z
	.object({
		name: z.string().trim().min(1, 'Name the department.').max(80),
		sortOrder: z.coerce.number().int().min(0).max(999).optional(),
		audience: z.enum(AUDIENCES),
		ageMin: optInt(0, 120),
		ageMax: optInt(0, 120),
		gradeMin: optInt(-1, 13),
		gradeMax: optInt(-1, 13),
		active: z.boolean().optional()
	})
	.refine((d) => d.ageMin == null || d.ageMax == null || d.ageMin <= d.ageMax, { message: 'The youngest age is more than the oldest.', path: ['ageMax'] })
	.refine((d) => d.gradeMin == null || d.gradeMax == null || d.gradeMin <= d.gradeMax, { message: 'The lowest grade is more than the highest.', path: ['gradeMax'] });

export type Department = typeof schema.ssDepartment.$inferSelect;

export async function listDepartments(actor: Actor | null, q: Q = db): Promise<Department[]> {
	requireAny(actor, 'ss.view', 'ss.edit', 'ss.class');
	return q.select().from(schema.ssDepartment).orderBy(asc(schema.ssDepartment.sortOrder), asc(schema.ssDepartment.name));
}

export async function createDepartment(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'ss.edit');
	const d = departmentSchema.parse(input);
	return db.transaction(async (tx) => {
		const [{ n }] = (await tx.execute<{ n: number }>(sql`select coalesce(max(sort_order), 0)::int + 1 as n from ss_department`)).rows;
		const [row] = await tx.insert(schema.ssDepartment).values({ ...d, sortOrder: d.sortOrder ?? n }).returning();
		await audit(tx, a, { action: 'create', entity: 'ss_department', entityId: row.id, after: row });
		return row;
	});
}

export async function updateDepartment(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'ss.edit');
	if (!uuid.safeParse(id).success) error(404, 'Department not found.');
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.ssDepartment).where(eq(schema.ssDepartment.id, id));
		if (!before) error(404, 'Department not found.');
		const d = departmentSchema.parse({ ...before, ...(input as object) });
		const [after] = await tx.update(schema.ssDepartment).set({ ...d, updatedAt: new Date() }).where(eq(schema.ssDepartment.id, id)).returning();
		await audit(tx, a, { action: 'update', entity: 'ss_department', entityId: id, before, after });
		return after;
	});
}

// ---------------------------------------------------------------------------
// Who teaches which class
// ---------------------------------------------------------------------------

/** SQL: group_member alias gm is a teacher, helper or substitute of its class on a date. */
function teachingOn(date: string): SQL {
	return sql`(gm.role in ('leader', 'assistant')
		and (gm.joined_on is null or gm.joined_on <= ${date}::date or not gm.substitute)
		and (gm.left_on is null or (gm.substitute and gm.left_on >= ${date}::date)))`;
}

/**
 * The classes a person teaches, helps in or substitutes in on a date: what a pass for that person may
 * report for. Passes use this to decide whether the person still has a teaching job.
 */
export async function teachingClassIds(personId: string, date = today(), q: Q = db): Promise<string[]> {
	const rows = await q.execute<{ id: string }>(sql`
		select distinct g.id from group_member gm join "group" g on g.id = gm.group_id
		where gm.person_id = ${personId} and g.kind = 'class' and g.deleted_at is null and g.active and ${teachingOn(date)}`);
	return rows.rows.map((r) => r.id);
}

/** Classes this signed-in user teaches (as their account or their linked person). */
async function actorClassIds(a: Actor): Promise<string[]> {
	const led = await ledGroupIds(a);
	if (!led.length) return [];
	const rows = await db.execute<{ id: string }>(sql`select id from "group" where kind = 'class' and deleted_at is null and id in (${sql.join(led.map((g) => sql`${g}::uuid`), sql`, `)})`);
	return rows.rows.map((r) => r.id);
}

/** The classes `who` may take roll and report for: every class for ss.edit, else their own. */
export async function reportableClassIds(who: Who | null): Promise<'all' | string[]> {
	if (!who) error(401, 'Sign in first.');
	if (isPass(who)) return teachingClassIds(who.personId);
	const a = requireAny(who, 'ss.class', 'ss.edit');
	if (can(a, 'ss.edit')) return 'all';
	return actorClassIds(a);
}

async function loadClass(q: Q, id: string) {
	if (!uuid.safeParse(id).success) error(404, 'Class not found.');
	const [g] = await q.select().from(schema.group).where(and(eq(schema.group.id, id), eq(schema.group.kind, 'class'), isNull(schema.group.deletedAt)));
	if (!g) error(404, 'Class not found.');
	return g;
}

/** The class, if `who` may report for it; 404 otherwise (a teacher does not learn other classes exist). */
async function requireClass(q: Q, who: Who | null, groupId: string) {
	const ids = await reportableClassIds(who);
	const g = await loadClass(q, groupId);
	if (ids !== 'all' && !ids.includes(g.id)) error(404, 'Class not found.');
	return { g, superintendent: ids === 'all' };
}

/** Teachers may report for today and the 14 days before; the superintendent for any day up to today. */
function checkDate(date: string, superintendent: boolean) {
	const now = today();
	if (date > now) error(400, 'That date has not come yet.');
	if (!superintendent && !withinTeacherWindow(date, now)) error(403, 'Reports can be entered or changed for the last 14 days only. Ask the Sunday school superintendent.');
}

/** The classes `who` may report for, for the class picker in My class. */
export async function myClasses(who: Who | null) {
	const ids = await reportableClassIds(who);
	const rows = await db.execute<{ id: string; name: string; room: string | null; department: string | null }>(sql`
		select g.id, g.name, g.room, d.name as department from "group" g left join ss_department d on d.id = g.department_id
		where g.kind = 'class' and g.deleted_at is null and g.active
			${ids === 'all' ? sql`` : ids.length ? sql`and g.id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})` : sql`and false`}
		order by d.sort_order nulls last, g.name`);
	return rows.rows;
}

// ---------------------------------------------------------------------------
// The class roll and the weekly report
// ---------------------------------------------------------------------------

type Student = { personId: string; name: string; joinedOn: string | null; child: boolean; parentName: string | null; parentPhone: string | null; followUp: boolean };

/** Students (role member) in the class on a date, with a parent's name and phone for children. */
async function studentsOn(q: Q, groupId: string, date: string): Promise<Student[]> {
	const rows = await q.execute<{ person_id: string; name: string; joined_on: string | null; birth_date: string | null; household_role: string; parent_name: string | null; parent_phone: string | null; follow_up: boolean }>(sql`
		select distinct on (p.id) p.id as person_id, ${name()} as name, gm.joined_on, p.birth_date, p.household_role,
			(select ${name('pp')} from person pp where pp.household_id = p.household_id and pp.id <> p.id and pp.deleted_at is null and pp.deceased_date is null and pp.household_role in ('head', 'spouse') order by pp.household_role desc, pp.mobile_phone is null limit 1) as parent_name,
			coalesce((select pp.mobile_phone from person pp where pp.household_id = p.household_id and pp.id <> p.id and pp.deleted_at is null and pp.deceased_date is null and pp.household_role in ('head', 'spouse') and pp.mobile_phone is not null order by pp.household_role desc limit 1), h.home_phone) as parent_phone,
			(p.follow_up_person_id is not null or p.follow_up_team_id is not null) as follow_up
		from group_member gm join person p on p.id = gm.person_id and p.deleted_at is null
		left join household h on h.id = p.household_id
		where gm.group_id = ${groupId} and gm.role = 'member'
			and (gm.joined_on is null or gm.joined_on <= ${date}::date) and (gm.left_on is null or gm.left_on >= ${date}::date)
		order by p.id, gm.joined_on`);
	return rows.rows
		.map((r) => {
			const age = ageOn(r.birth_date, date);
			const child = age !== null ? age < 18 : r.household_role === 'child';
			return { personId: r.person_id, name: r.name, joinedOn: r.joined_on, child, parentName: child ? r.parent_name : null, parentPhone: child ? r.parent_phone : null, followUp: r.follow_up };
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}

async function presentOn(q: Q, groupId: string, date: string) {
	const rows = await q.execute<{ person_id: string; name: string }>(sql`
		select a.person_id, ${name()} as name from group_attendance a join person p on p.id = a.person_id
		where a.group_id = ${groupId} and a.meeting_date = ${date}::date and a.present`);
	return rows.rows;
}

/**
 * The class roll for one date: students (present or not), visitors marked present, the report if one was
 * sent, the teachers, and who has been missing lately. Names, and for children a parent's name and phone:
 * no addresses, notes, giving or spiritual records.
 */
export async function classRoll(who: Who | null, groupId: string, date: string = today()) {
	const { g, superintendent } = await requireClass(db, who, groupId);
	const d = isoDate.parse(date);
	const settings = await ssSettings();
	const students = await studentsOn(db, groupId, d);
	const present = await presentOn(db, groupId, d);
	const presentIds = new Set(present.map((p) => p.person_id));
	const [report] = await db.select().from(schema.ssReport).where(and(eq(schema.ssReport.groupId, groupId), eq(schema.ssReport.reportDate, d)));
	const teachers = await db.execute<{ name: string; role: string; substitute: boolean }>(sql`
		select coalesce(${name()}, u.name) as name, gm.role, gm.substitute from group_member gm
		left join person p on p.id = gm.person_id left join "user" u on u.id = gm.user_id
		where gm.group_id = ${groupId} and ${teachingOn(d)} order by gm.role desc, 1`);
	// Missing lately: absent on each of the last N Sundays this class reported, up to this date.
	const reported = (await db.execute<{ d: string }>(sql`select report_date as d from ss_report where group_id = ${groupId} and report_date <= ${d}::date order by report_date desc limit ${settings.absentWeeks}`)).rows.map((r) => r.d);
	const att = reported.length
		? (await db.execute<{ person_id: string; d: string }>(sql`select person_id, meeting_date as d from group_attendance where group_id = ${groupId} and present and meeting_date in (${sql.join(reported.map((x) => sql`${x}::date`), sql`, `)})`)).rows
		: [];
	const lastPresent = new Map<string, string>();
	if (students.length) {
		const lp = await db.execute<{ person_id: string; d: string }>(sql`select person_id, max(meeting_date) as d from group_attendance where group_id = ${groupId} and present and person_id in (${sql.join(students.map((s) => sql`${s.personId}::uuid`), sql`, `)}) group by person_id`);
		for (const r of lp.rows) lastPresent.set(r.person_id, r.d);
	}
	const missing = students
		.filter((s) => isMissing(reported, new Set(att.filter((x) => x.person_id === s.personId).map((x) => x.d)), s.joinedOn, settings.absentWeeks))
		.map((s) => ({ personId: s.personId, name: s.name, lastPresent: lastPresent.get(s.personId) ?? null, parentName: s.parentName, parentPhone: s.parentPhone, followUp: s.followUp }));
	return {
		class: { id: g.id, name: g.name, room: g.room },
		date: d,
		canEdit: superintendent || withinTeacherWindow(d, today()),
		teachers: teachers.rows.map((t) => ({ name: t.name, role: t.substitute ? 'Substitute' : t.role === 'leader' ? 'Teacher' : 'Helper' })),
		students: students.map((s) => ({ ...s, present: presentIds.has(s.personId) })),
		visitors: present.filter((p) => !students.some((s) => s.personId === p.person_id)).map((p) => ({ personId: p.person_id, name: p.name })),
		report: report ?? null,
		missing,
		absentWeeks: settings.absentWeeks
	};
}

export const reportSchema = z.object({
	date: isoDate,
	present: z.array(uuid).max(500),
	bibles: z.preprocess((v) => (v === '' ? null : v), z.number().int().min(0).max(10_000).nullable()).optional(),
	/** The class offering in cents, for the report only (never a gift). */
	offeringCents: z.preprocess((v) => (v === '' ? null : v), z.number().int().min(0).max(100_000_000).nullable()).optional(),
	note: optText(1000)
});

/**
 * Saves a class's report for one Sunday: who was there (students and visitors), Bibles, the class offering
 * and a note. Enrolled is the number of students when the report was first sent. One audit row.
 */
export async function saveClassReport(who: Who | null, groupId: string, input: unknown) {
	return db.transaction(async (tx) => {
		const { g, superintendent } = await requireClass(tx, who, groupId);
		const d = reportSchema.parse(input);
		checkDate(d.date, superintendent);
		const w = who as Who;
		const students = await studentsOn(tx, groupId, d.date);
		const studentIds = new Set(students.map((s) => s.personId));
		const visitorsMarked = new Set((await presentOn(tx, groupId, d.date)).map((p) => p.person_id).filter((id) => !studentIds.has(id)));
		const present = [...new Set(d.present)];
		if (present.some((id) => !studentIds.has(id) && !visitorsMarked.has(id))) error(400, 'Someone marked present is not in this class. Add them as a visitor first.');
		const [before] = await tx.select().from(schema.ssReport).where(and(eq(schema.ssReport.groupId, groupId), eq(schema.ssReport.reportDate, d.date)));
		const recordedBy = isPass(w) ? `pass:${w.passDeviceId}` : w.userId;
		await tx.delete(schema.groupAttendance).where(and(eq(schema.groupAttendance.groupId, groupId), eq(schema.groupAttendance.meetingDate, d.date)));
		const rows = [...students.map((s) => ({ personId: s.personId, present: present.includes(s.personId) })), ...present.filter((id) => !studentIds.has(id)).map((personId) => ({ personId, present: true }))];
		if (rows.length) await tx.insert(schema.groupAttendance).values(rows.map((r) => ({ groupId, personId: r.personId, meetingDate: d.date, present: r.present, recordedBy })));
		const numbers = {
			present: present.length,
			visitors: present.filter((id) => !studentIds.has(id)).length,
			bibles: d.bibles ?? null,
			offeringCents: d.offeringCents ?? null,
			note: d.note ?? null
		};
		const byWho = isPass(w) ? { personId: w.personId, passDeviceId: w.passDeviceId, userId: null } : { personId: null, passDeviceId: null, userId: w.userId };
		let after;
		if (before) {
			[after] = await tx
				.update(schema.ssReport)
				.set({ ...numbers, editedBy: byWho.userId, editedByPersonId: byWho.personId, editedAt: new Date() })
				.where(eq(schema.ssReport.id, before.id))
				.returning();
		} else {
			[after] = await tx
				.insert(schema.ssReport)
				.values({ groupId, reportDate: d.date, enrolled: students.length, ...numbers, submittedBy: byWho.userId, submittedByPersonId: byWho.personId, passDeviceId: byWho.passDeviceId })
				.returning();
		}
		await audit(tx, auditor(w), { action: before ? 'update' : 'create', entity: 'ss_report', entityId: after.id, before: before ?? null, after, meta: { groupId, className: g.name, date: d.date, presentIds: present, ...passMeta(w, groupId) } });
		return after;
	});
}

/** Name-only matching (case and accents ignored) for the visitor search. */
function nameMatch(raw: string): SQL {
	const t = fold(raw.trim().replace(/\s+/g, ' ')).replace(/[\\%_]/g, (c) => '\\' + c);
	const f = (col: string) => sql.raw(`f_unaccent(lower(coalesce(${col}, '')))`);
	const like = `%${t}%`;
	const parts = [sql`${f('p.first_name')} like ${like}`, sql`${f('p.last_name')} like ${like}`, sql`${f('p.preferred_name')} like ${like}`, sql`${f("p.first_name || ' ' || p.last_name")} like ${like}`, sql`${f("coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name")} like ${like}`];
	return sql`(${sql.join(parts, sql` or `)})`;
}

/**
 * Before adding a visitor: people already in the church book with a matching name, so a returning visitor
 * is not entered twice. Names only (with their household's name to tell two apart).
 */
export async function findVisitor(who: Who | null, groupId: string, q: string) {
	await requireClass(db, who, groupId);
	const t = (q ?? '').trim();
	if (t.length < 2) return [];
	// A pass reads its class roll and nothing else of the church book: it finds only earlier visitors and
	// prospects (a returning visitor), by name, without their household.
	const pass = isPass(who);
	const rows = await db.execute<{ id: string; name: string; household: string | null }>(sql`
		select p.id, ${name()} as name, ${pass ? sql`null` : sql`h.name`} as household from person p left join household h on h.id = p.household_id and h.deleted_at is null
		where p.deleted_at is null and p.deceased_date is null and ${nameMatch(t.slice(0, 80))}
			${pass ? sql`and p.non_member_status in ('visitor','prospect')` : sql``}
		order by p.last_name, p.first_name limit 8`);
	return rows.rows;
}

export const visitorSchema = z.union([
	z.object({ date: isoDate, personId: uuid }),
	z.object({
		date: isoDate,
		firstName: z.string().trim().min(1, 'Enter a first name.').max(80),
		lastName: z.string().trim().min(1, 'Enter a last name.').max(80),
		phone: optText(40),
		/** For a child: a parent's name ("Martha Sampleton"). A household is made for the two of them. */
		parentName: optText(120)
	})
]);

/**
 * Adds a visitor to the class for a date and marks them present. A new person is a Visitor, first visit
 * that day; with a parent's name, the parent (a prospect, with the phone) and the child share a new
 * household. Someone already in the church book is only marked present.
 */
export async function addVisitor(who: Who | null, groupId: string, input: unknown) {
	return db.transaction(async (tx) => {
		const { g, superintendent } = await requireClass(tx, who, groupId);
		const d = visitorSchema.parse(input);
		checkDate(d.date, superintendent);
		const w = who as Who;
		const by = auditor(w);
		const meta = { groupId, className: g.name, date: d.date, howCame: `Sunday school, ${g.name}`, ...passMeta(w, groupId) };
		let personId: string;
		let created = false;
		let display: string;
		if ('personId' in d) {
			const [p] = await tx.select().from(schema.person).where(and(eq(schema.person.id, d.personId), isNull(schema.person.deletedAt), isNull(schema.person.deceasedDate)));
			if (!p) error(404, 'Person not found.');
			personId = p.id;
			display = `${p.preferredName ?? p.firstName} ${p.lastName}`;
		} else {
			let householdId: string | null = null;
			if (d.parentName) {
				const parts = d.parentName.trim().split(/\s+/);
				const parentFirst = parts.length > 1 ? parts.slice(0, -1).join(' ') : parts[0];
				const parentLast = parts.length > 1 ? parts[parts.length - 1] : d.lastName;
				const [h] = await tx.insert(schema.household).values({ name: `${parentLast} household` }).returning();
				await audit(tx, by, { action: 'create', entity: 'household', entityId: h.id, after: h, meta });
				householdId = h.id;
				const [parent] = await tx.insert(schema.person).values({ firstName: parentFirst, lastName: parentLast, householdId, householdRole: 'head', nonMemberStatus: 'prospect', mobilePhone: d.phone ?? null }).returning();
				await tx.insert(schema.householdHistory).values({ personId: parent.id, householdId, role: 'head', startDate: d.date });
				await audit(tx, by, { action: 'create', entity: 'person', entityId: parent.id, after: parent, meta: { ...meta, parentOfVisitor: true } });
			}
			const [p] = await tx
				.insert(schema.person)
				.values({ firstName: d.firstName, lastName: d.lastName, householdId, householdRole: householdId ? 'child' : 'other', nonMemberStatus: 'visitor', firstVisitDate: d.date, mobilePhone: d.parentName ? null : (d.phone ?? null) })
				.returning();
			if (householdId) await tx.insert(schema.householdHistory).values({ personId: p.id, householdId, role: 'child', startDate: d.date });
			await audit(tx, by, { action: 'create', entity: 'person', entityId: p.id, after: p, meta });
			personId = p.id;
			display = `${p.firstName} ${p.lastName}`;
			created = true;
		}
		const recordedBy = isPass(w) ? `pass:${w.passDeviceId}` : w.userId;
		await tx
			.insert(schema.groupAttendance)
			.values({ groupId, personId, meetingDate: d.date, present: true, recordedBy })
			.onConflictDoUpdate({ target: [schema.groupAttendance.groupId, schema.groupAttendance.personId, schema.groupAttendance.meetingDate], set: { present: true, recordedBy } });
		if (!created) await audit(tx, by, { action: 'update', entity: 'group_attendance', entityId: `${groupId}:${d.date}`, after: { present: [personId] }, meta: { ...meta, visitor: true } });
		return { personId, name: display, created };
	});
}

/**
 * "Assign a visit" for a student who has been missing: the normal follow-up assignment, to the teacher
 * who tapped it (a pass, or a user linked to their church record), else to the class's teacher.
 */
export async function assignAbsentee(who: Who | null, groupId: string, input: unknown) {
	return db.transaction(async (tx) => {
		const { g } = await requireClass(tx, who, groupId);
		// A pass takes the roll and sends the report; assigning visits stays with signed-in teachers.
		if (isPass(who)) error(403, 'Ask the church office to assign a visit.');
		const { personId } = z.object({ personId: uuid }).parse(input);
		const w = who as Who;
		const now = today();
		if (!(await studentsOn(tx, groupId, now)).some((s) => s.personId === personId)) error(404, 'Not in this class.');
		const teachers = (await tx.execute<{ person_id: string }>(sql`select gm.person_id from group_member gm where gm.group_id = ${groupId} and gm.person_id is not null and ${teachingOn(now)} order by gm.role desc, gm.substitute`)).rows.map((r) => r.person_id);
		const assignee = w.personId && teachers.includes(w.personId) ? w.personId : teachers[0];
		if (!assignee) error(409, 'This class has no teacher in the church book to assign the visit to. Ask the office to assign it.');
		const by = auditor(w);
		await ensureWorker(tx, by as unknown as Actor, assignee);
		const [p] = await tx.select().from(schema.person).where(eq(schema.person.id, personId));
		const before = { followUpPersonId: p.followUpPersonId, followUpTeamId: p.followUpTeamId, followUpStep: p.followUpStep, followUpDue: p.followUpDue };
		const after = { followUpPersonId: assignee, followUpTeamId: null, followUpStep: `Visit: missing from ${g.name}`, followUpDue: addDays(now, 7) };
		await tx.update(schema.person).set(after).where(eq(schema.person.id, personId));
		await audit(tx, by, { action: 'update', entity: 'follow_up', entityId: personId, before, after, meta: { groupId, reason: 'missing from Sunday school', ...passMeta(w, groupId) } });
		if (before.followUpPersonId !== assignee) await noteAssignments(tx, assignee, [personId], after.followUpStep, w.personId);
		return after;
	});
}

// ---------------------------------------------------------------------------
// The Sunday school page: departments with their classes, and who is not in a class
// ---------------------------------------------------------------------------

export async function overview(actor: Actor | null) {
	const a = requireAny(actor, 'ss.view');
	const departments = await listDepartments(a);
	const classes = await db.execute<{ id: string; name: string; department_id: string | null; room: string | null; active: boolean; meeting_time: string | null; teachers: string | null; enrolled: number; last_date: string | null; last_present: number | null }>(sql`
		select g.id, g.name, g.department_id, g.room, g.active, g.meeting_time,
			(select string_agg(coalesce(${name()}, u.name), ', ' order by gm.role desc) from group_member gm left join person p on p.id = gm.person_id left join "user" u on u.id = gm.user_id
				where gm.group_id = g.id and gm.role = 'leader' and gm.left_on is null and not gm.substitute) as teachers,
			(select count(*)::int from group_member gm where gm.group_id = g.id and gm.role = 'member' and gm.left_on is null) as enrolled,
			r.report_date as last_date, r.present as last_present
		from "group" g
		left join lateral (select report_date, present from ss_report where group_id = g.id order by report_date desc limit 1) r on true
		where g.kind = 'class' and g.deleted_at is null
		order by g.active desc, g.name`);
	const notIn = await notInClassPeople();
	const counts = Object.fromEntries(AUDIENCES.map((x) => [x, notIn.filter((p) => p.audience === x).length])) as Record<Audience, number>;
	const cls = classes.rows.map((c) => ({ id: c.id, name: c.name, departmentId: c.department_id, room: c.room, active: c.active, meetingTime: c.meeting_time, teachers: c.teachers, enrolled: c.enrolled, lastDate: c.last_date, lastPresent: c.last_present }));
	return {
		departments: departments.map((d) => ({ ...d, classes: cls.filter((c) => c.departmentId === d.id) })),
		unassigned: cls.filter((c) => !c.departmentId || !departments.some((d) => d.id === c.departmentId)),
		notInClass: counts,
		can: { edit: can(a, 'ss.edit') }
	};
}

/** Living members and attenders who are in no class at all (as a student, teacher or helper). */
async function notInClassPeople() {
	const now = today();
	const rows = await db.execute<{ id: string; name: string; birth_date: string | null; school_grade: number | null; school_grade_year: number | null; household_role: string; household: string | null; phone: string | null }>(sql`
		select p.id, ${name()} as name, p.birth_date, p.school_grade, p.school_grade_year, p.household_role, h.name as household, coalesce(p.mobile_phone, h.home_phone) as phone
		from person p left join household h on h.id = p.household_id
		where ${isAssignableSql()}
			and not exists (select 1 from group_member gm join "group" g on g.id = gm.group_id where gm.person_id = p.id and g.kind = 'class' and g.deleted_at is null and gm.left_on is null)
		order by p.last_name, p.first_name`);
	return rows.rows.map((r) => ({
		id: r.id,
		name: r.name,
		household: r.household,
		phone: r.phone,
		age: ageOn(r.birth_date, now),
		grade: gradeLabel(gradeOn(r.school_grade, r.school_grade_year, now)),
		audience: audienceFor({ birthDate: r.birth_date, grade: gradeOn(r.school_grade, r.school_grade_year, now), householdRole: r.household_role }, now)
	}));
}

/** "Not in a class" for one audience: an outreach list (especially for adults). */
export async function notInClass(actor: Actor | null, audience: string) {
	requireAny(actor, 'ss.view');
	const aud = z.enum(AUDIENCES).catch('adult').parse(audience);
	return { audience: aud, people: (await notInClassPeople()).filter((p) => p.audience === aud) };
}

// ---------------------------------------------------------------------------
// The Sunday school report (the record board)
// ---------------------------------------------------------------------------

export interface Totals {
	enrolled: number;
	present: number;
	visitors: number;
	bibles: number;
	offeringCents: number;
}
const zero = (): Totals => ({ enrolled: 0, present: 0, visitors: 0, bibles: 0, offeringCents: 0 });
function add(t: Totals, r: { enrolled: number; present: number; visitors: number; bibles: number | null; offering_cents: number | null }) {
	t.enrolled += r.enrolled;
	t.present += r.present;
	t.visitors += r.visitors;
	t.bibles += r.bibles ?? 0;
	t.offeringCents += Number(r.offering_cents ?? 0);
}

type ReportRow = { group_id: string; report_date: string; enrolled: number; present: number; visitors: number; bibles: number | null; offering_cents: number | null; note: string | null; entered_by: string | null; submitted_at: Date };

async function reportsOn(dates: string[]) {
	const rows = await db.execute<ReportRow>(sql`
		select r.group_id, r.report_date, r.enrolled, r.present, r.visitors, r.bibles, r.offering_cents, r.note, r.submitted_at,
			case when r.edited_by is not null then eu.name
				when r.edited_by_person_id is not null then ${name()} || ' (pass)'
				when r.submitted_by is not null then su.name
				else ${name()} || ' (pass, ' || coalesce(pd.label, 'phone') || ')' end as entered_by
		from ss_report r
		left join "user" su on su.id = r.submitted_by
		left join "user" eu on eu.id = r.edited_by
		left join person p on p.id = coalesce(r.edited_by_person_id, r.submitted_by_person_id)
		left join pass_device pd on pd.id = r.pass_device_id
		where r.report_date in (${sql.join(dates.map((d) => sql`${d}::date`), sql`, `)})`);
	return rows.rows;
}

/** The most recent Sunday with a report, up to today; else last Sunday. */
async function latestReportDate() {
	const [r] = (await db.execute<{ d: string | null }>(sql`select max(report_date) as d from ss_report where report_date <= ${today()}::date`)).rows;
	return r?.d ?? sundayOnOrBefore(today());
}

/**
 * Per class and per department: enrolled, present, visitors, Bibles and the class offering for one Sunday,
 * with department and church totals, compared with last Sunday and the same Sunday last year.
 */
export async function sundaySchoolReport(actor: Actor | null, date?: string | null) {
	requireAny(actor, 'ss.view');
	const d = date ? isoDate.parse(date) : await latestReportDate();
	const lastWeek = addDays(d, -7);
	const lastYear = sameSundayLastYear(d);
	const reports = await reportsOn([d, lastWeek, lastYear]);
	const departments = await db.select().from(schema.ssDepartment).orderBy(asc(schema.ssDepartment.sortOrder), asc(schema.ssDepartment.name));
	const reportedIds = new Set(reports.filter((r) => r.report_date === d).map((r) => r.group_id));
	const classes = (await db.select().from(schema.group).where(and(eq(schema.group.kind, 'class'), isNull(schema.group.deletedAt)))).filter((g) => g.active || reportedIds.has(g.id));
	const at = (gid: string, day: string) => reports.find((r) => r.group_id === gid && r.report_date === day);
	const groups = [...departments.map((dep) => ({ id: dep.id as string | null, name: dep.name })), { id: null, name: 'No department' }];
	const church = { now: zero(), lastWeek: zero(), lastYear: zero() };
	const out = groups
		.map((dep) => {
			const t = { now: zero(), lastWeek: zero(), lastYear: zero() };
			const rows = classes
				.filter((c) => (dep.id ? c.departmentId === dep.id : !c.departmentId || !departments.some((x) => x.id === c.departmentId)))
				.sort((a, b) => a.name.localeCompare(b.name))
				.map((c) => {
					const r = at(c.id, d);
					const lw = at(c.id, lastWeek);
					const ly = at(c.id, lastYear);
					if (r) add(t.now, r);
					if (lw) add(t.lastWeek, lw);
					if (ly) add(t.lastYear, ly);
					return {
						id: c.id,
						name: c.name,
						reported: Boolean(r),
						enrolled: r?.enrolled ?? null,
						present: r?.present ?? null,
						visitors: r?.visitors ?? null,
						bibles: r?.bibles ?? null,
						offeringCents: r ? Number(r.offering_cents ?? 0) : null,
						note: r?.note ?? null,
						enteredBy: r?.entered_by ?? null,
						lastWeekPresent: lw?.present ?? null,
						lastYearPresent: ly?.present ?? null
					};
				});
			for (const k of ['now', 'lastWeek', 'lastYear'] as const) for (const f of Object.keys(church.now) as (keyof Totals)[]) church[k][f] += t[k][f];
			return { id: dep.id, name: dep.name, classes: rows, totals: t.now, lastWeek: t.lastWeek, lastYear: t.lastYear };
		})
		.filter((dep) => dep.classes.length);
	return {
		date: d,
		lastWeekDate: lastWeek,
		lastYearDate: lastYear,
		departments: out,
		totals: church.now,
		lastWeek: church.lastWeek,
		lastYear: church.lastYear,
		reported: reportedIds.size,
		classCount: classes.length,
		hasLastWeek: reports.some((r) => r.report_date === lastWeek),
		hasLastYear: reports.some((r) => r.report_date === lastYear)
	};
}

/** Church totals for each reported Sunday in a range (for the MCP report over several weeks). */
export async function sundaySchoolTotals(actor: Actor | null, from: string, to: string) {
	requireAny(actor, 'ss.view');
	const rows = await db.execute<{ d: string; classes: number; enrolled: number; present: number; visitors: number; bibles: number; offering_cents: number }>(sql`
		select report_date as d, count(*)::int as classes, sum(enrolled)::int as enrolled, sum(present)::int as present, sum(visitors)::int as visitors,
			coalesce(sum(bibles), 0)::int as bibles, coalesce(sum(offering_cents), 0)::bigint as offering_cents
		from ss_report where report_date between ${isoDate.parse(from)}::date and ${isoDate.parse(to)}::date group by report_date order by report_date`);
	return rows.rows.map((r) => ({ date: r.d, classes: r.classes, enrolled: r.enrolled, present: r.present, visitors: r.visitors, bibles: r.bibles, offeringCents: Number(r.offering_cents) }));
}

// ---------------------------------------------------------------------------
// School grades
// ---------------------------------------------------------------------------

/** Sets a person's school grade as of this school year (it moves up on its own each school year). */
export async function setGrade(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'ss.edit', 'people.edit');
	const d = z.object({ personId: uuid, grade: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().int().min(-1).max(13).nullable()) }).parse(input);
	return db.transaction(async (tx) => {
		const [p] = await tx.select().from(schema.person).where(and(eq(schema.person.id, d.personId), isNull(schema.person.deletedAt)));
		if (!p) error(404, 'Person not found.');
		const before = { schoolGrade: p.schoolGrade, schoolGradeYear: p.schoolGradeYear };
		const after = { schoolGrade: d.grade, schoolGradeYear: d.grade === null ? null : schoolYearOf(today()) };
		await tx.update(schema.person).set({ ...after, updatedAt: new Date() }).where(eq(schema.person.id, p.id));
		await audit(tx, a, { action: 'update', entity: 'person', entityId: p.id, before, after });
		return { ...after, label: gradeLabel(d.grade) };
	});
}

// ---------------------------------------------------------------------------
// Promotion Sunday
// ---------------------------------------------------------------------------

async function promotionClasses() {
	const rows = await db.execute<{ id: string; name: string; gender: string | null; age_min: number | null; age_max: number | null; grade_min: number | null; grade_max: number | null; audience: string | null; d_age_min: number | null; d_age_max: number | null; d_grade_min: number | null; d_grade_max: number | null; sort_order: number | null }>(sql`
		select g.id, g.name, g.gender, g.age_min, g.age_max, g.grade_min, g.grade_max, d.audience, d.age_min as d_age_min, d.age_max as d_age_max, d.grade_min as d_grade_min, d.grade_max as d_grade_max, d.sort_order
		from "group" g left join ss_department d on d.id = g.department_id
		where g.kind = 'class' and g.deleted_at is null and g.active
		order by d.sort_order nulls last, g.name`);
	return rows.rows.map(
		(r): ClassForPromotion => ({
			id: r.id,
			name: r.name,
			gender: r.gender,
			audience: (r.audience ?? 'adult') as Audience,
			ageMin: r.age_min,
			ageMax: r.age_max,
			gradeMin: r.grade_min,
			gradeMax: r.grade_max,
			department: { ageMin: r.d_age_min, ageMax: r.d_age_max, gradeMin: r.d_grade_min, gradeMax: r.d_grade_max },
			order: r.sort_order ?? 999
		})
	);
}

/**
 * Next year's class for each student now in a children's or youth class, from their grade or age on
 * promotion Sunday and the class rules. Adults are never proposed.
 */
export async function promotionProposal(actor: Actor | null) {
	requireAny(actor, 'ss.edit');
	const settings = await ssSettings();
	const date = promotionDateOf(settings);
	const classes = await promotionClasses();
	const young = classes.filter((c) => c.audience !== 'adult');
	if (!young.length) return { date, canApply: today() >= date, rows: [], classes: classes.map((c) => ({ id: c.id, name: c.name, audience: c.audience })) };
	const students = await db.execute<{ person_id: string; name: string; birth_date: string | null; gender: string | null; school_grade: number | null; school_grade_year: number | null; group_id: string }>(sql`
		select distinct on (p.id) p.id as person_id, ${name()} as name, p.birth_date, p.gender, p.school_grade, p.school_grade_year, gm.group_id
		from group_member gm join person p on p.id = gm.person_id and p.deleted_at is null and p.deceased_date is null
		where gm.role = 'member' and gm.left_on is null and gm.group_id in (${sql.join(young.map((c) => sql`${c.id}::uuid`), sql`, `)})
		order by p.id, gm.joined_on desc nulls last`);
	const rows = students.rows
		.map((s) => {
			const p = propose({ personId: s.person_id, birthDate: s.birth_date, gender: s.gender, grade: s.school_grade, gradeYear: s.school_grade_year, currentClassId: s.group_id }, classes, date);
			return {
				personId: s.person_id,
				name: s.name,
				currentClassId: s.group_id,
				currentClass: classes.find((c) => c.id === s.group_id)?.name ?? '',
				grade: gradeLabel(gradeOn(s.school_grade, s.school_grade_year, date)),
				age: ageOn(s.birth_date, date),
				kind: p.kind,
				toClassId: 'to' in p ? p.to : null
			};
		})
		.sort((a, b) => a.currentClass.localeCompare(b.currentClass) || a.name.localeCompare(b.name));
	return { date, canApply: today() >= date, rows, classes: classes.map((c) => ({ id: c.id, name: c.name, audience: c.audience })) };
}

export const applySchema = z.object({
	moves: z.array(z.object({ personId: uuid, from: uuid, to: uuid.nullable() })).min(1, 'Nothing to apply.').max(2000)
});

/**
 * Applies promotion: each old class membership ends the day before promotion Sunday and the new one starts
 * that day, all in one transaction, one audit row per change plus one for the promotion.
 */
export async function applyPromotion(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'ss.edit');
	const d = applySchema.parse(input);
	const date = promotionDateOf(await ssSettings());
	if (today() < date) error(409, `Promotion can be applied on or after promotion Sunday (${date}).`);
	const dayBefore = addDays(date, -1);
	return db.transaction(async (tx) => {
		let moved = 0;
		let left = 0;
		for (const m of d.moves) {
			if (m.to === m.from) continue;
			await loadClass(tx, m.from);
			const [row] = await tx
				.select()
				.from(schema.groupMember)
				.where(and(eq(schema.groupMember.groupId, m.from), eq(schema.groupMember.personId, m.personId), eq(schema.groupMember.role, 'member'), isNull(schema.groupMember.leftOn)));
			if (!row) error(409, 'Someone on the list is no longer in their class. Reload the page and try again.');
			const leftOn = row.joinedOn && row.joinedOn > dayBefore ? row.joinedOn : dayBefore;
			const [ended] = await tx.update(schema.groupMember).set({ leftOn }).where(eq(schema.groupMember.id, row.id)).returning();
			await audit(tx, a, { action: 'delete', entity: 'group_member', entityId: row.id, before: row, after: ended, meta: { groupId: m.from, promotion: date } });
			if (m.to) {
				const to = await loadClass(tx, m.to);
				if (!to.active) error(409, `${to.name} is not active.`);
				const [already] = await tx.select({ id: schema.groupMember.id }).from(schema.groupMember).where(and(eq(schema.groupMember.groupId, m.to), eq(schema.groupMember.personId, m.personId), eq(schema.groupMember.role, 'member'), isNull(schema.groupMember.leftOn)));
				if (!already) {
					const [added] = await tx.insert(schema.groupMember).values({ groupId: m.to, personId: m.personId, role: 'member', joinedOn: date }).returning();
					await audit(tx, a, { action: 'create', entity: 'group_member', entityId: added.id, after: added, meta: { groupId: m.to, promotion: date } });
				}
				moved += 1;
			} else left += 1;
		}
		await audit(tx, a, { action: 'update', entity: 'ss_promotion', entityId: date, meta: { moved, left } });
		return { date, moved, left };
	});
}

// ---------------------------------------------------------------------------
// On person and household pages, and in search
// ---------------------------------------------------------------------------

/** Whether this user sees Sunday school classes on people's pages. */
export function seesClasses(actor: Actor | null) {
	return canAny(actor, 'ss.view', 'groups.view');
}

/**
 * A person's Sunday school line: their class and teacher, what they teach, their grade, and the last 13
 * Sundays as present, absent (their class reported) or no report. Null for users who do not see classes
 * (unless they teach this person).
 */
export async function personSundaySchool(actor: Actor | null, personId: string) {
	if (!actor) return null;
	const now = today();
	const classes = await db.execute<{ id: string; name: string; role: string; substitute: boolean; left_on: string | null; joined_on: string | null; teachers: string | null }>(sql`
		select g.id, g.name, gm.role, gm.substitute, gm.left_on, gm.joined_on,
			(select string_agg(coalesce(${name('tp')}, tu.name), ', ') from group_member t left join person tp on tp.id = t.person_id left join "user" tu on tu.id = t.user_id
				where t.group_id = g.id and t.role = 'leader' and t.left_on is null and not t.substitute) as teachers
		from group_member gm join "group" g on g.id = gm.group_id
		where gm.person_id = ${personId} and g.kind = 'class' and g.deleted_at is null
			and (gm.left_on is null or (gm.substitute and gm.left_on >= ${now}::date))
		order by g.name`);
	if (!seesClasses(actor)) {
		const mine = await actorClassIds(actor);
		if (!classes.rows.some((c) => mine.includes(c.id))) return null;
	}
	const [p] = await db.select({ grade: schema.person.schoolGrade, year: schema.person.schoolGradeYear, status: schema.person.nonMemberStatus, firstVisit: schema.person.firstVisitDate }).from(schema.person).where(eq(schema.person.id, personId));
	if (!p) return null;
	const sundays = lastSundays(now, 13);
	const from = sundays[0];
	const present = new Set(
		(await db.execute<{ d: string }>(sql`select distinct a.meeting_date as d from group_attendance a join "group" g on g.id = a.group_id where g.kind = 'class' and a.person_id = ${personId} and a.present and a.meeting_date >= ${from}::date`)).rows.map((r) => r.d)
	);
	// Sundays a class they were a student in reported.
	const expected = new Set(
		(
			await db.execute<{ d: string }>(sql`
			select distinct r.report_date as d from ss_report r join group_member gm on gm.group_id = r.group_id
			where gm.person_id = ${personId} and gm.role = 'member' and r.report_date >= ${from}::date
				and (gm.joined_on is null or gm.joined_on <= r.report_date) and (gm.left_on is null or gm.left_on >= r.report_date)`)
		).rows.map((r) => r.d)
	);
	const [first] = (
		await db.execute<{ d: string; name: string }>(sql`
		select a.meeting_date as d, g.name from group_attendance a join "group" g on g.id = a.group_id
		where g.kind = 'class' and a.person_id = ${personId} and a.present order by a.meeting_date limit 1`)
	).rows;
	return {
		classes: classes.rows.filter((c) => c.role === 'member').map((c) => ({ id: c.id, name: c.name, teachers: c.teachers })),
		teaches: classes.rows.filter((c) => c.role !== 'member').map((c) => ({ id: c.id, name: c.name, role: c.substitute ? `Substitute${c.left_on ? ` until ${c.left_on}` : ''}` : c.role === 'leader' ? 'Teacher' : 'Helper' })),
		grade: gradeLabel(gradeOn(p.grade, p.year, now)),
		gradeValue: gradeOn(p.grade, p.year, now),
		dots: sundays.map((d) => ({ date: d, mark: present.has(d) ? ('present' as const) : expected.has(d) ? ('absent' as const) : ('none' as const) })),
		firstCame: first && p.status === 'visitor' && (!p.firstVisit || p.firstVisit === first.d) ? { date: first.d, how: `Sunday school, ${first.name}` } : null,
		canSetGrade: canAny(actor, 'ss.edit', 'people.edit')
	};
}

/** Each person's current class (as a student), for household pages and search results. */
export async function classesFor(actor: Actor | null, personIds: string[]): Promise<Map<string, string>> {
	const out = new Map<string, string>();
	if (!personIds.length || !seesClasses(actor)) return out;
	const rows = await db.execute<{ person_id: string; name: string }>(sql`
		select gm.person_id, string_agg(g.name, ', ' order by g.name) as name from group_member gm join "group" g on g.id = gm.group_id
		where g.kind = 'class' and g.deleted_at is null and gm.role = 'member' and gm.left_on is null
			and gm.person_id in (${sql.join(personIds.map((p) => sql`${p}::uuid`), sql`, `)})
		group by gm.person_id`);
	for (const r of rows.rows) out.set(r.person_id, r.name);
	return out;
}


/** A class's recent reports, newest first. The caller has already checked the actor may see the class. */
export async function recentClassReports(groupId: string, limit = 12) {
	const rows = await db.execute<{ d: string; enrolled: number; present: number; visitors: number; bibles: number | null; offering_cents: number | null }>(sql`
		select report_date as d, enrolled, present, visitors, bibles, offering_cents from ss_report where group_id = ${groupId} order by report_date desc limit ${limit}`);
	return rows.rows.map((r) => ({ date: r.d, enrolled: r.enrolled, present: r.present, visitors: r.visitors, bibles: r.bibles, offeringCents: r.offering_cents === null ? null : Number(r.offering_cents) }));
}
