/**
 * Service attendance: a head count per service, not a roll. Services (Settings › Church details) are
 * managed with admin.settings; counts are entered with attendance.record (an usher at the back, or a
 * pass, see below); the report needs attendance.view.
 *
 * The Sunday school service's number comes from the Sunday school class reports (the sum of each class's
 * present count, which already includes its visitors), so nobody counts Sunday school twice. Once any
 * class has reported for a date, the Sunday school head count for that date is read-only; when no class
 * reported, an usher can still enter one.
 *
 * Who is counting: a signed-in user (an Actor), or a pass (a phone signed in once by email for an usher,
 * which has no user account). saveCount takes either, and the audit row says which.
 */
import { error } from '@sveltejs/kit';
import { and, asc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { can, requireAny, type Actor } from '../actor';
import { isoDate, optText, today } from './common';
import { addDays, byMonth, localNow, nearestService, serviceStats, weekdayOf, type Point } from '#lib/attendance';

/** A pass: an usher's phone, signed in once by email. The caller has already checked it may record counts. */
export interface PassIdentity {
	kind: 'pass';
	personId: string;
	passDeviceId: string;
	/** The person's name, for the audit row ("Sarah Exampleton (pass)"). */
	name: string;
	/** The device label, "iPhone, Safari". */
	device: string;
	ip?: string | null;
}

/** Who is entering a count: a signed-in user, or a pass. */
export type CountBy = Actor | PassIdentity;

export const isPass = (by: CountBy): by is PassIdentity => (by as PassIdentity).kind === 'pass';

/** How far back a pass can enter or change a count. */
export const PASS_EDIT_DAYS = 14;

export type ServiceRow = typeof schema.service.$inferSelect;
export type CountRow = typeof schema.serviceCount.$inferSelect;

// ---------------------------------------------------------------------------
// Services (Settings › Church details › Services)
// ---------------------------------------------------------------------------

const time = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Use a time like 10:45.');
export const serviceSchema = z.object({
	name: z.string().trim().min(1, 'Give the service a name.').max(60),
	weekday: z.coerce.number().int().min(0).max(6),
	time,
	active: z.boolean().default(true)
});
const servicePatch = serviceSchema.partial().extend({ move: z.enum(['up', 'down']).optional() }).strict();

async function allServices(q: Q = db) {
	return q.select().from(schema.service).orderBy(asc(schema.service.sortOrder), asc(schema.service.name));
}

/** Every service, active or not, in the church's order. */
export async function listServices(actor: Actor | null) {
	requireAny(actor, 'admin.settings', 'attendance.record', 'attendance.view');
	return allServices();
}

export async function createService(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const d = serviceSchema.parse(input);
	return db.transaction(async (tx) => {
		const [{ next }] = (await tx.execute<{ next: number }>(sql`select coalesce(max(sort_order), 0)::int + 1 as next from service`)).rows;
		const [row] = await tx.insert(schema.service).values({ ...d, sortOrder: next }).returning();
		await audit(tx, a, { action: 'create', entity: 'service', entityId: row.id, after: row });
		return row;
	});
}

/** Rename, change the day or time, turn on or off, or move up or down. Services are never deleted (their counts stay). */
export async function updateService(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	if (!z.string().uuid().safeParse(id).success) error(404, 'No such service.');
	const d = servicePatch.parse(input);
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.service).where(eq(schema.service.id, id)).for('update');
		if (!before) error(404, 'No such service.');
		const { move, ...fields } = d;
		if (move) {
			const list = await allServices(tx);
			const i = list.findIndex((s) => s.id === id);
			const j = move === 'up' ? i - 1 : i + 1;
			if (j >= 0 && j < list.length) {
				[list[i], list[j]] = [list[j], list[i]];
				for (let k = 0; k < list.length; k++) if (list[k].sortOrder !== k + 1) await tx.update(schema.service).set({ sortOrder: k + 1 }).where(eq(schema.service.id, list[k].id));
			}
		}
		const [after] = await tx
			.update(schema.service)
			.set({ ...fields, updatedAt: sql`now()` })
			.where(eq(schema.service.id, id))
			.returning();
		await audit(tx, a, { action: 'update', entity: 'service', entityId: id, before, after, meta: move ? { move } : undefined });
		return after;
	});
}

// ---------------------------------------------------------------------------
// The count form
// ---------------------------------------------------------------------------

/** The Sunday school total for a date: the sum of the class reports' present counts, and how many classes reported. */
export async function sundaySchoolReported(date: string, q: Q = db): Promise<{ total: number; classes: number }> {
	const [r] = (
		await q.execute<{ total: number; classes: number }>(sql`
			select coalesce(sum(r.present), 0)::int as total, count(*)::int as classes
			from ss_report r join "group" g on g.id = r.group_id
			where r.report_date = ${date} and g.deleted_at is null`)
	).rows;
	return { total: r?.total ?? 0, classes: r?.classes ?? 0 };
}

/** The service an usher most likely means now (see nearestService). Null when no service is active. */
export async function defaultServiceId(now: { date: string; time: string } = localNow()): Promise<string | null> {
	const list = await allServices();
	return nearestService(list, now)?.id ?? null;
}

async function peopleNames(ids: string[]) {
	if (!ids.length) return new Map<string, string>();
	const rows = await db.execute<{ id: string; name: string }>(sql`select id, coalesce(preferred_name, first_name) || ' ' || last_name as name from person where id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`);
	return new Map(rows.rows.map((r) => [r.id, r.name]));
}

async function userNames(ids: string[]) {
	if (!ids.length) return new Map<string, string>();
	const rows = await db.execute<{ id: string; name: string }>(sql`select id, name from "user" where id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`);
	return new Map(rows.rows.map((r) => [r.id, r.name]));
}

/** Pass device labels ("iPhone, Safari") by id. */
async function deviceLabels(ids: string[]) {
	if (!ids.length) return new Map<string, string>();
	const rows = await db.select({ id: schema.passDevice.id, label: schema.passDevice.label }).from(schema.passDevice).where(inArray(schema.passDevice.id, ids));
	return new Map(rows.map((r) => [r.id, r.label]));
}

/** The counts entered for one date, with who entered and last changed each ("Sarah Exampleton (pass, iPhone, Safari)"). */
async function countsFor(date: string) {
	const rows = await db.select().from(schema.serviceCount).where(eq(schema.serviceCount.countDate, date)).orderBy(asc(schema.serviceCount.enteredAt));
	const users = await userNames([...new Set(rows.flatMap((r) => [r.enteredBy, r.editedBy]).filter((x): x is string => !!x))]);
	const people = await peopleNames([...new Set(rows.flatMap((r) => [r.enteredByPersonId, r.editedByPersonId]).filter((x): x is string => !!x))]);
	const devices = await deviceLabels([...new Set(rows.map((r) => r.passDeviceId).filter((x): x is string => !!x))]);
	// passDeviceId is the device of the last pass that saved the count.
	const who = (userId: string | null, personId: string | null, deviceId: string | null) =>
		userId ? (users.get(userId) ?? 'Someone') : personId ? `${people.get(personId) ?? 'Someone'} (pass${deviceId && devices.has(deviceId) ? `, ${devices.get(deviceId)}` : ''})` : null;
	return rows.map((r) => ({
		id: r.id,
		serviceId: r.serviceId,
		specialName: r.specialName,
		date: r.countDate,
		total: r.total,
		children: r.children,
		visitors: r.visitors,
		note: r.note,
		enteredBy: who(r.enteredBy, r.enteredByPersonId, r.passDeviceId),
		enteredAt: r.enteredAt,
		editedBy: who(r.editedBy, r.editedByPersonId, r.passDeviceId),
		editedAt: r.editedAt
	}));
}

/**
 * Everything the count form needs for one date: the active services, the one to preselect, the counts
 * already entered that day, and the Sunday school classes' reported total.
 * A pass calls this after checking the person is an usher; a user needs attendance.record or attendance.view.
 */
export async function countForm(by: CountBy | null, date?: string) {
	if (!by || !isPass(by)) requireAny(by as Actor | null, 'attendance.record', 'attendance.view');
	const d = date ? isoDate.parse(date) : today();
	const services = (await allServices()).filter((s) => s.active);
	const now = localNow();
	return {
		date: d,
		today: now.date,
		services: services.map((s) => ({ id: s.id, name: s.name, weekday: s.weekday, time: s.time, sundaySchool: s.sundaySchool, active: s.active })),
		defaultServiceId: nearestService(services, now)?.id ?? null,
		counts: await countsFor(d),
		sundaySchool: await sundaySchoolReported(d)
	};
}

const blankToNull = (v: unknown) => (v === '' || v === undefined ? null : v);
const count = (max: number) => z.preprocess(blankToNull, z.coerce.number().int('Whole numbers only.').min(0, 'Can’t be less than 0.').max(max, `That’s more than ${max}.`).nullable().optional());

export const countSchema = z
	.object({
		date: isoDate,
		serviceId: z.preprocess(blankToNull, z.string().uuid().nullable().optional()),
		/** A special meeting not in the service list (a revival night, a fellowship). */
		specialName: z.preprocess((v) => (typeof v === 'string' ? blankToNull(v.trim()) : blankToNull(v)), z.string().max(80).nullable().optional()),
		total: z.preprocess(blankToNull, z.coerce.number({ message: 'Enter the head count.' }).int('Whole numbers only.').min(0, 'Can’t be less than 0.').max(100_000, 'That’s more than 100,000.')),
		children: count(100_000),
		visitors: count(100_000),
		note: optText(500)
	})
	.refine((d) => Boolean(d.serviceId) !== Boolean(d.specialName), { message: 'Pick a service, or choose Other and name the meeting.', path: ['serviceId'] })
	.refine((d) => d.children == null || d.children <= d.total, { message: 'More children than the total.', path: ['children'] })
	.refine((d) => d.visitors == null || d.visitors <= d.total, { message: 'More visitors than the total.', path: ['visitors'] });

export type CountInput = z.input<typeof countSchema>;

/**
 * Enter or correct a head count. One count per service per date (and per special meeting name per date):
 * saving again changes it, keeping the old numbers in the audit history and who changed it.
 *
 * A user needs attendance.record. A pass is checked by its caller (the person must be an usher, inside a
 * service window); here it is recorded as that person and device, with audit source "pass".
 * `opts.source` marks counts from an MCP tool ("mcp").
 */
export async function saveCount(by: CountBy | null, input: unknown, opts: { source?: 'app' | 'mcp' } = {}) {
	const pass = by && isPass(by) ? by : null;
	const user = pass ? null : requireAny(by as Actor | null, 'attendance.record');
	const d = countSchema.parse(input);
	if (d.date > today()) error(400, 'That date hasn’t come yet.');
	// A pass works on the last 14 days only; older counts are changed by a signed-in user.
	if (pass && d.date < addDays(today(), -PASS_EDIT_DAYS)) error(403, `A pass can enter counts for the last ${PASS_EDIT_DAYS} days. Ask the church office to change an older one.`);
	const who = pass
		? { enteredBy: null, enteredByPersonId: pass.personId, passDeviceId: pass.passDeviceId }
		: { enteredBy: user!.userId, enteredByPersonId: null, passDeviceId: null };
	const auditActor = pass ? { userId: '', name: `${pass.name} (pass, ${pass.device})`, ip: pass.ip ?? null } : user!;
	const meta = pass ? { source: 'pass', personId: pass.personId, passDeviceId: pass.passDeviceId, device: pass.device } : opts.source === 'mcp' ? { source: 'mcp' } : undefined;

	return db.transaction(async (tx) => {
		let service: ServiceRow | null = null;
		if (d.serviceId) {
			[service] = await tx.select().from(schema.service).where(eq(schema.service.id, d.serviceId));
			if (!service) error(400, 'That service isn’t in the list.');
			if (service.sundaySchool) {
				const ss = await sundaySchoolReported(d.date, tx);
				if (ss.classes > 0) error(409, `Sunday school’s number comes from the class reports (${ss.total} from ${ss.classes} ${ss.classes === 1 ? 'class' : 'classes'}).`);
			}
		}
		const match = d.serviceId
			? and(eq(schema.serviceCount.serviceId, d.serviceId), eq(schema.serviceCount.countDate, d.date))
			: and(isNull(schema.serviceCount.serviceId), sql`lower(${schema.serviceCount.specialName}) = lower(${d.specialName!})`, eq(schema.serviceCount.countDate, d.date));
		const [before] = await tx.select().from(schema.serviceCount).where(match).for('update');
		const values = { total: d.total, children: d.children ?? null, visitors: d.visitors ?? null, note: d.note ?? null };
		if (before) {
			// A pass changes only the counts it entered itself.
			if (pass && before.enteredByPersonId !== pass.personId) error(403, 'Someone else entered this count. Ask the church office to change it.');
			const [after] = await tx
				.update(schema.serviceCount)
				.set({ ...values, editedBy: who.enteredBy, editedByPersonId: who.enteredByPersonId, editedAt: sql`now()`, passDeviceId: who.passDeviceId ?? before.passDeviceId })
				.where(eq(schema.serviceCount.id, before.id))
				.returning();
			await audit(tx, auditActor, { action: 'update', entity: 'service_count', entityId: after.id, before, after, meta: { ...meta, service: service?.name ?? before.specialName } });
			return { count: after, created: false };
		}
		const [row] = await tx
			.insert(schema.serviceCount)
			.values({ serviceId: d.serviceId ?? null, specialName: d.serviceId ? null : d.specialName!, countDate: d.date, ...values, ...who })
			.returning();
		await audit(tx, auditActor, { action: 'create', entity: 'service_count', entityId: row.id, after: row, meta: { ...meta, service: service?.name ?? row.specialName } });
		return { count: row, created: true };
	});
}

// ---------------------------------------------------------------------------
// The attendance report
// ---------------------------------------------------------------------------

/**
 * Each service's counts by date, from `from` to `to`. The Sunday school service's number for a date is
 * the class reports' total when any class reported, else the usher's head count.
 */
async function seriesFor(from: string, to: string) {
	const services = await allServices();
	const counts = await db
		.select({ serviceId: schema.serviceCount.serviceId, specialName: schema.serviceCount.specialName, date: schema.serviceCount.countDate, total: schema.serviceCount.total, children: schema.serviceCount.children, visitors: schema.serviceCount.visitors })
		.from(schema.serviceCount)
		.where(and(gte(schema.serviceCount.countDate, from), lte(schema.serviceCount.countDate, to)))
		.orderBy(asc(schema.serviceCount.countDate));
	const ss = (
		await db.execute<{ date: string; total: number; classes: number }>(sql`
			select r.report_date::text as date, sum(r.present)::int as total, count(*)::int as classes
			from ss_report r join "group" g on g.id = r.group_id
			where r.report_date between ${from} and ${to} and g.deleted_at is null
			group by r.report_date`)
	).rows;
	const series = new Map<string, Point[]>();
	for (const s of services) series.set(s.id, []);
	for (const c of counts) if (c.serviceId) series.get(c.serviceId)?.push({ date: c.date, total: c.total });
	const ssService = services.find((s) => s.sundaySchool);
	if (ssService) {
		const byDate = new Map(series.get(ssService.id)!.map((p) => [p.date, p]));
		for (const r of ss) byDate.set(r.date, { date: r.date, total: r.total });
		series.set(ssService.id, [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1)));
	}
	const specials = counts.filter((c) => !c.serviceId).map((c) => ({ name: c.specialName!, date: c.date, total: c.total, children: c.children, visitors: c.visitors }));
	return { services, series, specials, ssDates: new Set(ss.map((r) => r.date)) };
}

/**
 * The attendance report for a year (default this year): per service, the weekly counts, the latest count,
 * the 4-week and year averages, the high and low, the same week last year, and month totals and averages;
 * plus special meetings. Services with no counts that year and turned off are left out.
 */
export async function attendanceReport(actor: Actor | null, opts: { year?: number; asOf?: string } = {}) {
	requireAny(actor, 'attendance.view');
	const t = today();
	const year = opts.year ?? Number(t.slice(0, 4));
	const asOf = opts.asOf ?? (year === Number(t.slice(0, 4)) ? t : `${year}-12-31`);
	// From a year and a week before, so "same week last year" works for the first weeks of the year.
	const { services, series, specials, ssDates } = await seriesFor(`${year - 1}-01-01`, `${year}-12-31`);
	const rows = services
		.map((s) => {
			const pts = series.get(s.id) ?? [];
			const thisYear = pts.filter((p) => p.date.startsWith(String(year)) && p.date <= asOf);
			return {
				id: s.id,
				name: s.name,
				weekday: s.weekday,
				time: s.time,
				active: s.active,
				sundaySchool: s.sundaySchool,
				stats: serviceStats(pts, asOf),
				weeks: thisYear.map((p) => ({ ...p, fromClasses: s.sundaySchool && ssDates.has(p.date) })),
				months: byMonth(thisYear, year),
				yearTotal: thisYear.reduce((n, p) => n + p.total, 0)
			};
		})
		.filter((s) => s.active || s.weeks.length > 0);
	const [{ first }] = (await db.execute<{ first: string | null }>(sql`select min(count_date)::text as first from service_count`)).rows;
	const firstYear = first ? Number(first.slice(0, 4)) : year;
	return { year, asOf, services: rows, specials: specials.filter((x) => x.date.startsWith(String(year))), years: Array.from({ length: Number(t.slice(0, 4)) - Math.min(firstYear, year) + 1 }, (_, i) => Number(t.slice(0, 4)) - i) };
}

/**
 * The dashboard line, "Last Sunday: 142 morning, 87 evening", with each change from the week before.
 * Null without attendance.view or when nothing was counted on a Sunday in the last five weeks.
 */
export async function lastSundaySummary(actor: Actor | null) {
	if (!can(actor, 'attendance.view')) return null;
	const t = today();
	const { services, series } = await seriesFor(addDays(t, -42), t);
	const sundays = services.filter((s) => s.weekday === 0 && s.active);
	let latest: string | null = null;
	for (const s of sundays) for (const p of series.get(s.id) ?? []) if (weekdayOf(p.date) === 0 && (!latest || p.date > latest)) latest = p.date;
	if (!latest) return null;
	const before = addDays(latest, -7);
	const items = sundays
		.map((s) => {
			const pts = series.get(s.id) ?? [];
			const now = pts.find((p) => p.date === latest);
			const prev = pts.find((p) => p.date === before);
			return now ? { id: s.id, name: s.name, total: now.total, previous: prev?.total ?? null } : null;
		})
		.filter((x): x is NonNullable<typeof x> => !!x);
	return { date: latest, items };
}

/** For MCP and tests: the counts in a date range, by service (Sunday school from the class reports when they reported). */
export async function countsBetween(actor: Actor | null, from: string, to: string) {
	requireAny(actor, 'attendance.view');
	const { services, series, specials } = await seriesFor(isoDate.parse(from), isoDate.parse(to));
	return { services: services.map((s) => ({ id: s.id, name: s.name, counts: series.get(s.id) ?? [] })), specials };
}

export type AttendanceReport = Awaited<ReturnType<typeof attendanceReport>>;
