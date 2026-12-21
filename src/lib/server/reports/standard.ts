/**
 * The standard reports (reports.md part 1): the reports a Baptist church asks for, by section. Each one
 * runs for a date range (or as of today), returns a ReportResult, and is listed only for those who may
 * see its data, exactly as the pages are. runStandardReport is the one way in: the /reports pages, the
 * API (JSON, CSV, PDF) and MCP's run_report all come through it, so the column checks (forViewer) and
 * the audit row are never skipped.
 *
 * Money is integer cents. Giving columns are marked giving: true and spiritual ones need spiritual.view.
 * Every giving report is for giving.view only, as a whole.
 */
import { error } from '@sveltejs/kit';
import { sql } from 'drizzle-orm';
import { db } from '../db';
import { can, requireAny, type Actor } from '../actor';
import { statusSql, today, STATUS_LABEL, type PersonStatus } from '../services/common';
import { churchRoll } from '../services/reports';
import { COUNTED } from '../services/giving';
import { faithPromiseReport } from '../services/faithPromise';
import { ssSettings, sundaySchoolTotals } from '../services/sundaySchool';
import { auditReport, forViewer, withTotals, type ReportOutput } from './output';
import { DISMISSED_TYPES, EVENT_LABEL, RECEIVED_TYPES } from '#lib/churchbook';
import { isMissing, sundayOnOrBefore } from '#lib/sundaySchool';
import { monthsIn, rangeText, resolveRange, yearBefore, type DateRange, type ReportColumn, type ReportGroup, type ReportResult, type ReportRow } from '#lib/reports';
import { FUNNEL_LABEL, FUNNEL_STEPS, SPIRITUAL_STEPS, funnel, lapsedWindow, type FunnelPerson, type FunnelStep } from '#lib/standardReports';

export type ReportSection = 'church_book' | 'outreach' | 'attendance' | 'giving' | 'people';

export interface StandardReport {
	id: string;
	section: ReportSection;
	title: string;
	description: string;
	/** Whether the report (and so its link) is there for this person at all. */
	visible(a: Actor): boolean;
	/** Runs over a date range (This year, Last year, ...); otherwise as of today. */
	usesRange: boolean;
	run(a: Actor, range: DateRange | null): Promise<ReportResult>;
}

export const SECTION_LABEL: Record<ReportSection, string> = {
	church_book: 'Church book',
	outreach: 'Outreach',
	attendance: 'Attendance',
	giving: 'Giving',
	people: 'People'
};

const NAME = sql.raw(`coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name`);
const shortMonth = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 15)).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
/** The same month one year earlier ("2026-03" to "2025-03"). */
const priorMonth = (ym: string) => `${Number(ym.slice(0, 4)) - 1}${ym.slice(4)}`;
const rangeOf = (r: DateRange | null) => r ?? resolveRange('this_year', today());
const sqlDate = (d: string) => sql`${d}::date`;
/** "This date column falls in the range" (for telling this range from the year before in one query). */
const inRange = (col: string, r: DateRange) => sql`(${sql.raw(col)} between ${sqlDate(r.from)} and ${sqlDate(r.to)})`;
const people = (a: Actor) => can(a, 'people.view');
const giving = (a: Actor) => can(a, 'giving.view');
const personHref = (a: Actor, id: string) => (people(a) ? `/members/${id}` : null);

// ---------------------------------------------------------------------------
// Church book
// ---------------------------------------------------------------------------

const roll: StandardReport = {
	id: 'roll',
	section: 'church_book',
	title: 'The church roll',
	description: 'Members on the roll on a date, by status, with totals',
	visible: people,
	usesRange: true,
	async run(a, range) {
		const r = rangeOf(range);
		// The roll on the last day of the range (today at the latest).
		const asOf = r.to < today() ? r.to : today();
		const roll = await churchRoll(a, asOf);
		const columns: ReportColumn[] = [
			{ key: 'name', label: 'Name', type: 'name', hrefKey: 'href' },
			{ key: 'household', label: 'Household', type: 'text' },
			{ key: 'how', label: 'Received', type: 'text' },
			{ key: 'received', label: 'Date received', type: 'date' }
		];
		const row = (p: (typeof roll.people)[number]): ReportRow => ({ name: p.name, href: `/members/${p.id}`, household: p.householdName, how: EVENT_LABEL[p.receivedType] ?? p.receivedType, received: p.receivedDate });
		const resident = roll.people.filter((p) => !p.nonResident).map(row);
		const away = roll.people.filter((p) => p.nonResident).map(row);
		const groups: ReportGroup[] = [{ label: 'Members', rows: resident, totals: {} }];
		if (away.length) groups.push({ label: 'Non-resident members', rows: away, totals: {} });
		return {
			id: 'roll',
			title: 'The church roll',
			subtitle: `As of ${longDate(asOf)}: ${roll.count} on the roll (${resident.length} resident, ${away.length} non-resident)`,
			range: { ...r, from: r.from, to: asOf },
			columns,
			rows: [...resident, ...away],
			groups
		};
	}
};

const receivedDismissed: StandardReport = {
	id: 'received-dismissed',
	section: 'church_book',
	title: 'Received and dismissed',
	description: 'By month and by method, with net growth against the same months last year',
	visible: people,
	usesRange: true,
	async run(a, range) {
		const r = rangeOf(range);
		const prior = yearBefore(r);
		const rows = await db.execute<{ m: string; type: string; cur: boolean; n: number }>(sql`
			select to_char(e.event_date, 'YYYY-MM') as m, e.type, ${inRange('e.event_date', r)} as cur, count(*)::int as n
			from membership_event e join person p on p.id = e.person_id
			where e.deleted_at is null and p.deleted_at is null and e.type <> 'letter_requested'
				and (${inRange('e.event_date', r)} or ${inRange('e.event_date', prior)})
			group by 1, 2, 3`);
		const n = (m: string, t: string, cur = true) => rows.rows.find((x) => x.m === m && x.type === t && x.cur === cur)?.n ?? 0;
		const netOf = (m: string, cur: boolean) => RECEIVED_TYPES.reduce((s, t) => s + n(m, t, cur), 0) - DISMISSED_TYPES.reduce((s, t) => s + n(m, t, cur), 0);
		const net = (m: string) => netOf(m, true);
		const priorNet = (m: string) => netOf(priorMonth(m), false);
		const months = monthsIn(r);
		const columns: ReportColumn[] = [
			{ key: 'month', label: 'Month', type: 'month' },
			...RECEIVED_TYPES.map((t) => ({ key: t, label: EVENT_LABEL[t], type: 'int' as const, total: true })),
			{ key: 'received', label: 'Total received', type: 'int', total: true },
			...DISMISSED_TYPES.map((t) => ({ key: t, label: EVENT_LABEL[t], type: 'int' as const, total: true })),
			{ key: 'dismissed', label: 'Total dismissed', type: 'int', total: true },
			{ key: 'net', label: 'Net', type: 'int', total: true }
		];
		const out = months.map((m) => {
			const row: ReportRow = { month: m };
			for (const t of [...RECEIVED_TYPES, ...DISMISSED_TYPES]) row[t] = n(m, t);
			row.received = RECEIVED_TYPES.reduce((s, t) => s + n(m, t), 0);
			row.dismissed = DISMISSED_TYPES.reduce((s, t) => s + n(m, t), 0);
			row.net = net(m);
			return row;
		});
		const growth = months.reduce((s, m) => s + net(m), 0);
		const priorGrowth = months.reduce((s, m) => s + priorNet(m), 0);
		return {
			id: 'received-dismissed',
			title: 'Received and dismissed',
			subtitle: `Net growth ${signed(growth)}; the same months last year ${signed(priorGrowth)}`,
			range: r,
			columns,
			rows: out,
			charts: [
				{
					kind: 'line',
					title: 'Net growth by month',
					labels: months.map(shortMonth),
					series: [
						{ label: 'This range', values: months.map(net) },
						{ label: 'A year earlier', values: months.map(priorNet) }
					]
				}
			]
		};
	}
};

// ---------------------------------------------------------------------------
// Outreach
// ---------------------------------------------------------------------------

const salvationsBaptisms: StandardReport = {
	id: 'salvations-baptisms',
	section: 'outreach',
	title: 'Salvations and baptisms',
	description: 'By month and by year, last year beside this year',
	visible: (a) => people(a) && can(a, 'spiritual.view'),
	usesRange: true,
	async run(a, range) {
		const r = rangeOf(range);
		const prior = yearBefore(r);
		// Baptisms here only: a baptism at another church is a record of the past, not this church's work.
		const rows = await db.execute<{ m: string; type: string; cur: boolean; n: number }>(sql`
			select to_char(s.event_date, 'YYYY-MM') as m, s.type, ${inRange('s.event_date', r)} as cur, count(*)::int as n
			from spiritual_record s join person p on p.id = s.person_id
			where s.deleted_at is null and p.deleted_at is null and s.event_date is not null
				and (s.type = 'salvation' or (s.type = 'baptism' and not s.elsewhere))
				and (${inRange('s.event_date', r)} or ${inRange('s.event_date', prior)})
			group by 1, 2, 3`);
		const n = (m: string, t: string, cur = true) => rows.rows.find((x) => x.m === m && x.type === t && x.cur === cur)?.n ?? 0;
		const months = monthsIn(r);
		const sp = ['spiritual.view'] as const;
		const columns: ReportColumn[] = [
			{ key: 'month', label: 'Month', type: 'month' },
			{ key: 'salvations', label: 'Salvations', type: 'int', total: true, needs: [...sp] },
			{ key: 'salvationsPrior', label: 'A year earlier', type: 'int', total: true, needs: [...sp] },
			{ key: 'baptisms', label: 'Baptisms here', type: 'int', total: true, needs: [...sp] },
			{ key: 'baptismsPrior', label: 'A year earlier ', type: 'int', total: true, needs: [...sp] }
		];
		const out = months.map((m) => ({ month: m, salvations: n(m, 'salvation'), salvationsPrior: n(priorMonth(m), 'salvation', false), baptisms: n(m, 'baptism'), baptismsPrior: n(priorMonth(m), 'baptism', false) }));
		const years = [...new Set(months.map((m) => m.slice(0, 4)))];
		return {
			id: 'salvations-baptisms',
			title: 'Salvations and baptisms',
			subtitle: 'Each month beside the same month a year earlier',
			range: r,
			columns,
			rows: out,
			groups: years.map((y) => ({ label: y, rows: out.filter((x) => x.month.startsWith(y)), totals: {} })),
			charts: [
				{ kind: 'line', title: 'Salvations by month', labels: months.map(shortMonth), series: [{ label: 'This range', values: out.map((x) => x.salvations) }, { label: 'A year earlier', values: out.map((x) => x.salvationsPrior) }] },
				{ kind: 'bar', title: 'Baptisms by month', labels: months.map(shortMonth), series: [{ label: 'This range', values: out.map((x) => x.baptisms) }, { label: 'A year earlier', values: out.map((x) => x.baptismsPrior) }] }
			]
		};
	}
};

/**
 * Visitors whose first visit falls in the range, and the date each reached the later steps (on or after
 * the first visit). Came back: present in a Sunday school class after the first visit (dated), or an
 * attender or member now without a dated return. Saved and baptized only with spiritual.view.
 */
async function funnelPeople(a: Actor, r: DateRange): Promise<(FunnelPerson & { name: string })[]> {
	const spiritual = can(a, 'spiritual.view');
	const rows = await db.execute<{ id: string; name: string; first_visit: string; returned: string | null; status: string; saved: string | null; baptized: string | null; joined: string | null }>(sql`
		select p.id, ${NAME} as name, p.first_visit_date as first_visit,
			(select min(ga.meeting_date) from group_attendance ga where ga.person_id = p.id and ga.present and ga.meeting_date > p.first_visit_date) as returned,
			${statusSql()} as status,
			${spiritual ? sql`(select min(s.event_date) from spiritual_record s where s.person_id = p.id and s.deleted_at is null and s.type = 'salvation' and s.event_date >= p.first_visit_date)` : sql`null`} as saved,
			${spiritual ? sql`(select min(s.event_date) from spiritual_record s where s.person_id = p.id and s.deleted_at is null and s.type = 'baptism' and not s.elsewhere and s.event_date >= p.first_visit_date)` : sql`null`} as baptized,
			(select min(e.event_date) from membership_event e where e.person_id = p.id and e.deleted_at is null and e.type like 'received_%' and e.event_date >= p.first_visit_date) as joined
		from person p
		where p.deleted_at is null and not p.account_placeholder and p.first_visit_date between ${sqlDate(r.from)} and ${sqlDate(r.to)}
		order by p.first_visit_date, p.last_name`);
	return rows.rows.map((p) => ({
		id: p.id,
		name: p.name,
		firstVisit: p.first_visit,
		returned: p.returned,
		returnedUndated: !p.returned && ['attender', 'member', 'non_resident_member'].includes(p.status),
		saved: p.saved,
		baptized: p.baptized,
		joined: p.joined
	}));
}

function funnelSteps(a: Actor): FunnelStep[] {
	return FUNNEL_STEPS.filter((s) => can(a, 'spiritual.view') || !SPIRITUAL_STEPS.includes(s));
}

const rangeQuery = (r: DateRange) => `range=${r.preset}${r.preset === 'custom' ? `&from=${r.from}&to=${r.to}` : ''}`;

const visitorFunnel: StandardReport = {
	id: 'visitor-funnel',
	section: 'outreach',
	title: 'Visitor funnel',
	description: 'Of first-time visitors in the range: how many came back, were saved, baptized and joined',
	visible: people,
	usesRange: true,
	async run(a, range) {
		const r = rangeOf(range);
		const steps = funnelSteps(a);
		const rows = funnel(await funnelPeople(a, r), steps);
		return {
			id: 'visitor-funnel',
			title: 'Visitor funnel',
			subtitle: 'Visitors whose first visit falls in the range. Each count opens the list of those people.',
			hidden: steps.length < FUNNEL_STEPS.length ? { count: 0, reason: "Saved and baptized are left out because you can't see salvation and baptism records." } : undefined,
			range: r,
			columns: [
				{ key: 'step', label: 'Step', type: 'text', hrefKey: 'href' },
				{ key: 'count', label: 'People', type: 'int', hrefKey: 'href' },
				{ key: 'percent', label: 'Of first visits', type: 'percent' },
				{ key: 'fromFirst', label: 'Median days from first visit', type: 'days' },
				{ key: 'fromPrevious', label: 'Median days from the step before', type: 'days' }
			],
			rows: rows.map((x) => ({ step: x.label, count: x.count, percent: x.percent, fromFirst: x.medianFromFirst, fromPrevious: x.medianFromPrevious, href: `/reports/visitor-funnel/${x.step}?${rangeQuery(r)}` }))
		};
	}
};

/** The people behind one count of the visitor funnel (the list a count opens). */
export async function visitorFunnelList(actor: Actor | null, step: string, range: DateRange): Promise<ReportResult> {
	const a = requireAny(actor, 'people.view');
	const steps = funnelSteps(a);
	if (!(FUNNEL_STEPS as readonly string[]).includes(step)) error(404, 'Not found');
	if (!(steps as string[]).includes(step)) error(403, 'Your role does not allow this.');
	const s = step as FunnelStep;
	const all = await funnelPeople(a, range);
	const [row] = funnel(all, [s]);
	const who = all.filter((p) => row.ids.includes(p.id));
	const dateKey = s === 'first_visit' ? null : s;
	return forViewer(a, {
		id: `visitor-funnel-${s}`,
		title: `Visitor funnel: ${FUNNEL_LABEL[s]}`,
		subtitle: 'Visitors whose first visit falls in the range',
		range,
		columns: [
			{ key: 'name', label: 'Name', type: 'name', hrefKey: 'href' },
			{ key: 'firstVisit', label: 'First visit', type: 'date' },
			...(dateKey ? [{ key: 'date', label: FUNNEL_LABEL[s], type: 'date' as const, ...(SPIRITUAL_STEPS.includes(s) ? { needs: ['spiritual.view' as const] } : {}) }] : [])
		],
		rows: who.map((p) => ({ name: p.name, href: `/members/${p.id}`, firstVisit: p.firstVisit, date: dateKey ? p[dateKey] : null }))
	});
}

const visitationActivity: StandardReport = {
	id: 'visitation-activity',
	section: 'outreach',
	title: 'Visitation activity',
	description: 'Visits made by each worker by week, the outcomes, and follow-ups open and overdue',
	visible: people,
	usesRange: true,
	async run(a, range) {
		const r = rangeOf(range);
		const rows = await db.execute<{ visit_date: string; outcomes: string[]; pid: string | null; uid: string | null; wname: string | null }>(sql`
			select v.visit_date, v.outcomes, w->>'personId' as pid, w->>'userId' as uid, w->>'name' as wname
			from visit v left join lateral jsonb_array_elements(case when jsonb_typeof(v.workers) = 'array' then v.workers else '[]'::jsonb end) w on true
			where v.deleted_at is null and v.source <> 'letter' and v.visit_date between ${sqlDate(r.from)} and ${sqlDate(r.to)}`);
		// A worker's account linked to their church record counts as that person.
		const users = await db.execute<{ id: string; person_id: string | null; name: string }>(sql`select id, person_id, name from "user"`);
		const userPerson = new Map(users.rows.map((u) => [u.id, u]));
		const key = (x: { pid: string | null; uid: string | null; wname: string | null }) => {
			const pid = x.pid ?? (x.uid ? userPerson.get(x.uid)?.person_id : null) ?? null;
			return pid ? `p:${pid}` : x.uid ? `u:${x.uid}` : x.wname ? `n:${x.wname}` : 'none';
		};
		const workers = new Map<string, { name: string; personId: string | null; weeks: Map<string, ReportRow> }>();
		for (const x of rows.rows) {
			const k = key(x);
			const personId = k.startsWith('p:') ? k.slice(2) : null;
			const w = workers.get(k) ?? { name: x.wname ?? (x.uid ? (userPerson.get(x.uid)?.name ?? 'Someone') : 'No worker recorded'), personId, weeks: new Map() };
			const week = sundayOnOrBefore(x.visit_date);
			const row = w.weeks.get(week) ?? { week, visits: 0, gospel: 0, saved: 0, invited: 0, notHome: 0 };
			row.visits = Number(row.visits) + 1;
			const has = (o: string) => (x.outcomes ?? []).includes(o);
			if (has('gospel_presented')) row.gospel = Number(row.gospel) + 1;
			if (has('saved')) row.saved = Number(row.saved) + 1;
			if (has('invited')) row.invited = Number(row.invited) + 1;
			if (has('not_home')) row.notHome = Number(row.notHome) + 1;
			w.weeks.set(week, row);
			workers.set(k, w);
		}
		// Follow-ups open now for each worker who is a person in the church book.
		const ids = [...workers.values()].map((w) => w.personId).filter((x): x is string => !!x);
		const fu = ids.length
			? await db.execute<{ pid: string; open: number; overdue: number }>(sql`
				select p.follow_up_person_id as pid, count(*)::int as open, count(*) filter (where p.follow_up_due < ${sqlDate(today())})::int as overdue
				from person p where p.deleted_at is null and p.follow_up_person_id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}) group by 1`)
			: { rows: [] as { pid: string; open: number; overdue: number }[] };
		const groups: ReportGroup[] = [...workers.values()]
			.sort((x, y) => x.name.localeCompare(y.name))
			.map((w) => {
				const f = fu.rows.find((x) => x.pid === w.personId);
				const followUps = w.personId ? `: ${f?.open ?? 0} follow-ups open, ${f?.overdue ?? 0} overdue` : '';
				return { label: `${w.name}${followUps}`, rows: [...w.weeks.values()].sort((x, y) => String(x.week).localeCompare(String(y.week))), totals: {} };
			});
		return {
			id: 'visitation-activity',
			title: 'Visitation activity',
			subtitle: 'Visits by each worker, week by week (a visit with two workers counts for each). Follow-ups are as of today.',
			range: r,
			columns: [
				{ key: 'week', label: 'Week of', type: 'date' },
				{ key: 'visits', label: 'Visits', type: 'int', total: true },
				{ key: 'gospel', label: 'Gospel presented', type: 'int', total: true },
				{ key: 'saved', label: 'Saved', type: 'int', total: true, needs: ['spiritual.view'] },
				{ key: 'invited', label: 'Invited', type: 'int', total: true },
				{ key: 'notHome', label: 'Not home', type: 'int', total: true }
			],
			rows: groups.flatMap((g) => g.rows),
			groups
		};
	}
};

// ---------------------------------------------------------------------------
// Attendance (head counts by week are the Attendance report, /attendance/report)
// ---------------------------------------------------------------------------

const sundaySchoolClasses: StandardReport = {
	id: 'sunday-school-classes',
	section: 'attendance',
	title: 'Sunday school by class',
	description: 'Each class and department over the range: Sundays reported, average present, visitors, Bibles, offering',
	visible: (a) => can(a, 'ss.view'),
	usesRange: true,
	async run(a, range) {
		const r = rangeOf(range);
		const rows = await db.execute<{ id: string; name: string; dept: string | null; dept_order: number | null; sundays: number; enrolled: number; present: number; visitors: number; bibles: number; offering: string }>(sql`
			select g.id, g.name, d.name as dept, d.sort_order as dept_order, count(*)::int as sundays,
				round(avg(sr.enrolled))::int as enrolled, round(avg(sr.present))::int as present,
				sum(sr.visitors)::int as visitors, coalesce(sum(sr.bibles), 0)::int as bibles, coalesce(sum(sr.offering_cents), 0)::bigint as offering
			from ss_report sr join "group" g on g.id = sr.group_id and g.deleted_at is null
			left join ss_department d on d.id = g.department_id
			where sr.report_date between ${sqlDate(r.from)} and ${sqlDate(r.to)}
			group by g.id, g.name, d.name, d.sort_order
			order by d.sort_order nulls last, g.name`);
		const out: ReportRow[] = rows.rows.map((x) => ({ name: x.name, href: `/sunday-school/classes/${x.id}`, dept: x.dept ?? 'No department', sundays: x.sundays, enrolled: x.enrolled, present: x.present, visitors: x.visitors, bibles: x.bibles, offering: Number(x.offering) }));
		const depts = [...new Set(out.map((x) => String(x.dept)))];
		const weeks = await sundaySchoolTotals(a, r.from, r.to);
		return {
			id: 'sunday-school-classes',
			title: 'Sunday school by class',
			subtitle: 'Averages are per Sunday the class reported. The class offering is for this report; the money is counted with the church offering.',
			range: r,
			columns: [
				{ key: 'name', label: 'Class', type: 'text', hrefKey: 'href' },
				{ key: 'sundays', label: 'Sundays reported', type: 'int' },
				{ key: 'enrolled', label: 'Average enrolled', type: 'int' },
				{ key: 'present', label: 'Average present', type: 'int' },
				{ key: 'visitors', label: 'Visitors', type: 'int', total: true },
				{ key: 'bibles', label: 'Bibles', type: 'int', total: true },
				{ key: 'offering', label: 'Class offering', type: 'cents', total: true }
			],
			rows: out,
			groups: depts.map((d) => ({ label: d, rows: out.filter((x) => x.dept === d), totals: {} })),
			charts: weeks.length > 1 ? [{ kind: 'line', title: 'Present each Sunday, all classes', labels: weeks.map((w) => new Date(`${w.date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })), series: [{ label: 'Present', values: weeks.map((w) => w.present) }] }] : []
		};
	}
};

const missingLately: StandardReport = {
	id: 'missing-lately',
	section: 'attendance',
	title: 'Missing lately',
	description: 'Students who have missed their class the last Sundays in a row, with their last attendance',
	visible: (a) => can(a, 'ss.view'),
	usesRange: false,
	async run(a) {
		const settings = await ssSettings();
		const weeks = settings.absentWeeks;
		const now = today();
		const classes = await db.execute<{ id: string; name: string; dept: string | null }>(sql`
			select g.id, g.name, d.name as dept from "group" g left join ss_department d on d.id = g.department_id
			where g.kind = 'class' and g.active and g.deleted_at is null order by d.sort_order nulls last, g.name`);
		const out: ReportRow[] = [];
		for (const c of classes.rows) {
			const reported = (await db.execute<{ d: string }>(sql`select report_date::text as d from ss_report where group_id = ${c.id} and report_date <= ${sqlDate(now)} order by report_date desc limit ${weeks}`)).rows.map((x) => x.d);
			if (reported.length < weeks) continue;
			const students = await db.execute<{ id: string; name: string; joined_on: string | null; follow_up: boolean; last: string | null; recent: string[] | null }>(sql`
				select p.id, ${NAME} as name, gm.joined_on::text as joined_on,
					(p.follow_up_person_id is not null or p.follow_up_team_id is not null) as follow_up,
					(select max(ga.meeting_date)::text from group_attendance ga where ga.group_id = ${c.id} and ga.person_id = p.id and ga.present) as last,
					(select array_agg(ga.meeting_date::text) from group_attendance ga where ga.group_id = ${c.id} and ga.person_id = p.id and ga.present and ga.meeting_date in (${sql.join(reported.map((d) => sql`${d}::date`), sql`, `)})) as recent
				from group_member gm join person p on p.id = gm.person_id and p.deleted_at is null and p.deceased_date is null
				where gm.group_id = ${c.id} and gm.role = 'member' and (gm.left_on is null or gm.left_on >= ${sqlDate(now)})
				order by p.last_name, p.first_name`);
			for (const s of students.rows) {
				if (!isMissing(reported, new Set(s.recent ?? []), s.joined_on, weeks)) continue;
				out.push({ name: s.name, href: personHref(a, s.id), className: c.name, dept: c.dept ?? '', last: s.last, followUp: s.follow_up ? 'Assigned' : '' });
			}
		}
		return {
			id: 'missing-lately',
			title: 'Missing lately',
			subtitle: `Absent on each of the last ${weeks} Sundays their class reported (the number is a Sunday school setting)`,
			range: null,
			columns: [
				{ key: 'name', label: 'Name', type: 'name', hrefKey: 'href' },
				{ key: 'className', label: 'Class', type: 'text' },
				{ key: 'dept', label: 'Department', type: 'text' },
				{ key: 'last', label: 'Last here', type: 'date' },
				{ key: 'followUp', label: 'Follow-up', type: 'text' }
			],
			rows: out
		};
	}
};

// ---------------------------------------------------------------------------
// Giving (giving.view only, as a whole)
// ---------------------------------------------------------------------------

const unitHref = (id: string) => `/giving/${id}`;

const givingByFund: StandardReport = {
	id: 'giving-by-fund',
	section: 'giving',
	title: 'Giving by fund',
	description: 'Each fund by month, this range beside the same months last year',
	visible: giving,
	usesRange: true,
	async run(a, range) {
		const r = rangeOf(range);
		const prior = yearBefore(r);
		const rows = await db.execute<{ fund_id: string; name: string; m: string | null; cur: boolean | null; cents: string | null }>(sql`
			select f.id as fund_id, f.name, to_char(c.gift_date, 'YYYY-MM') as m, ${inRange('c.gift_date', r)} as cur, sum(c.amount_cents) as cents
			from fund f left join contribution c on c.fund_id = f.id and ${COUNTED}
				and (${inRange('c.gift_date', r)} or ${inRange('c.gift_date', prior)})
			where f.deleted_at is null
			group by f.id, f.name, f.sort_order, m, cur order by f.sort_order, f.name`);
		const months = monthsIn(r);
		const funds = new Map<string, ReportRow>();
		const cents = (x: { cents: string | null }) => Number(x.cents ?? 0);
		const priorByMonth = new Map<string, number>();
		for (const x of rows.rows) {
			const f = funds.get(x.fund_id) ?? { name: x.name, total: 0, prior: 0, ...Object.fromEntries(months.map((m) => [`m${m}`, 0])) };
			if (x.m && x.cur) {
				f[`m${x.m}`] = Number(f[`m${x.m}`] ?? 0) + cents(x);
				f.total = Number(f.total) + cents(x);
			} else if (x.m) {
				f.prior = Number(f.prior) + cents(x);
				priorByMonth.set(x.m, (priorByMonth.get(x.m) ?? 0) + cents(x));
			}
			funds.set(x.fund_id, f);
		}
		const out = [...funds.values()].filter((f) => f.total || f.prior);
		const monthTotal = (m: string) => out.reduce((s, f) => s + Number(f[`m${m}`] ?? 0), 0);
		return {
			id: 'giving-by-fund',
			title: 'Giving by fund',
			subtitle: 'Counted gifts: closed offerings and direct gifts',
			range: r,
			giving: true,
			columns: [
				{ key: 'name', label: 'Fund', type: 'text', giving: true },
				...months.map((m) => ({ key: `m${m}`, label: shortMonth(m), type: 'cents' as const, giving: true, total: true })),
				{ key: 'total', label: 'Total', type: 'cents', giving: true, total: true },
				{ key: 'prior', label: 'A year earlier', type: 'cents', giving: true, total: true }
			],
			rows: out,
			charts: [{ kind: 'bar', title: 'All funds by month', labels: months.map(shortMonth), valueType: 'cents', series: [{ label: 'This range', values: months.map(monthTotal) }, { label: 'A year earlier', values: months.map((m) => priorByMonth.get(priorMonth(m)) ?? 0) }] }]
		};
	}
};

const giversByMonth: StandardReport = {
	id: 'givers-by-month',
	section: 'giving',
	title: 'Givers by month',
	description: 'How many giving units gave each month, beside the same month last year',
	visible: giving,
	usesRange: true,
	async run(a, range) {
		const r = rangeOf(range);
		const prior = yearBefore(r);
		const rows = await db.execute<{ m: string; cur: boolean; units: number; gifts: number; cents: string }>(sql`
			select to_char(c.gift_date, 'YYYY-MM') as m, ${inRange('c.gift_date', r)} as cur, count(distinct c.giving_unit_id)::int as units, count(*)::int as gifts, sum(c.amount_cents) as cents
			from contribution c
			where ${COUNTED} and c.giving_unit_id is not null
				and (${inRange('c.gift_date', r)} or ${inRange('c.gift_date', prior)})
			group by 1, 2`);
		const at = (m: string, cur = true) => rows.rows.find((x) => x.m === m && x.cur === cur);
		const months = monthsIn(r);
		const out = months.map((m) => ({ month: m, units: at(m)?.units ?? 0, gifts: at(m)?.gifts ?? 0, amount: Number(at(m)?.cents ?? 0), prior: at(priorMonth(m), false)?.units ?? 0 }));
		return {
			id: 'givers-by-month',
			title: 'Givers by month',
			subtitle: 'Giving units with at least one counted gift that month (loose cash is not a giver)',
			range: r,
			giving: true,
			columns: [
				{ key: 'month', label: 'Month', type: 'month' },
				{ key: 'units', label: 'Giving units', type: 'int', giving: true },
				{ key: 'gifts', label: 'Gifts', type: 'int', giving: true, total: true },
				{ key: 'amount', label: 'Amount', type: 'cents', giving: true, total: true },
				{ key: 'prior', label: 'Giving units a year earlier', type: 'int', giving: true }
			],
			rows: out,
			charts: [{ kind: 'line', title: 'Giving units by month', labels: months.map(shortMonth), series: [{ label: 'This range', values: out.map((x) => x.units) }, { label: 'A year earlier', values: out.map((x) => x.prior) }] }]
		};
	}
};

const faithPromise: StandardReport = {
	id: 'faith-promise',
	section: 'giving',
	title: 'Faith promise',
	description: 'Each commitment for the year against what has been given',
	visible: giving,
	usesRange: true,
	async run(a, range) {
		const r = rangeOf(range);
		// Faith promises are made for a year: the year the range ends in.
		const year = Number(r.to.slice(0, 4));
		const fp = await faithPromiseReport(a, year);
		return {
			id: 'faith-promise',
			title: 'Faith promise',
			subtitle: fp.fund ? `${year} commitments to ${fp.fund.name}` : `${year} commitments`,
			note: fp.fund ? (fp.givenWithoutPromiseCents ? `Also given to ${fp.fund.name} without a promise: ${fp.unitsWithoutPromise} giving ${fp.unitsWithoutPromise === 1 ? 'unit' : 'units'}.` : undefined) : 'No fund is marked for faith promise yet. Choose it in Giving, Funds.',
			range: { preset: 'custom', from: `${year}-01-01`, to: `${year}-12-31` },
			giving: true,
			columns: [
				{ key: 'name', label: 'Giver', type: 'name', giving: true, hrefKey: 'href' },
				{ key: 'envelope', label: 'Envelope', type: 'text', giving: true },
				{ key: 'promised', label: 'Promised', type: 'cents', giving: true, total: true },
				{ key: 'given', label: 'Given', type: 'cents', giving: true, total: true },
				{ key: 'remaining', label: 'Remaining', type: 'cents', giving: true, total: true },
				{ key: 'percent', label: 'Given of promise', type: 'percent', giving: true }
			],
			rows: fp.rows.map((x) => ({ name: x.name, href: unitHref(x.givingUnitId), envelope: x.envelope, promised: x.promisedCents, given: x.givenCents, remaining: x.remainingCents, percent: x.percent }))
		};
	}
};

const firstTimeGivers: StandardReport = {
	id: 'first-time-givers',
	section: 'giving',
	title: 'First-time givers',
	description: 'Giving units whose first counted gift falls in the range',
	visible: giving,
	usesRange: true,
	async run(a, range) {
		const r = rangeOf(range);
		const rows = await db.execute<{ id: string; name: string; first: string; fund: string; first_cents: string; total: string; gifts: number }>(sql`
			with firsts as (
				select c.giving_unit_id as id, min(c.gift_date) as first from contribution c
				where ${COUNTED} and c.giving_unit_id is not null group by 1
			)
			select gu.id, gu.name, f.first::text as first,
				(select fu.name from contribution c join fund fu on fu.id = c.fund_id where c.giving_unit_id = gu.id and ${COUNTED} and c.gift_date = f.first order by c.created_at limit 1) as fund,
				(select sum(c.amount_cents) from contribution c where c.giving_unit_id = gu.id and ${COUNTED} and c.gift_date = f.first) as first_cents,
				(select sum(c.amount_cents) from contribution c where c.giving_unit_id = gu.id and ${COUNTED} and c.gift_date between ${sqlDate(r.from)} and ${sqlDate(r.to)}) as total,
				(select count(*)::int from contribution c where c.giving_unit_id = gu.id and ${COUNTED} and c.gift_date between ${sqlDate(r.from)} and ${sqlDate(r.to)}) as gifts
			from firsts f join giving_unit gu on gu.id = f.id and gu.deleted_at is null
			where f.first between ${sqlDate(r.from)} and ${sqlDate(r.to)}
			order by f.first, gu.name`);
		return {
			id: 'first-time-givers',
			title: 'First-time givers',
			subtitle: 'Giving units whose first counted gift ever falls in the range',
			range: r,
			giving: true,
			columns: [
				{ key: 'name', label: 'Giver', type: 'name', giving: true, hrefKey: 'href' },
				{ key: 'first', label: 'First gift', type: 'date', giving: true },
				{ key: 'fund', label: 'Fund', type: 'text', giving: true },
				{ key: 'firstAmount', label: 'First gift amount', type: 'cents', giving: true },
				{ key: 'gifts', label: 'Gifts in the range', type: 'int', giving: true, total: true },
				{ key: 'total', label: 'Given in the range', type: 'cents', giving: true, total: true }
			],
			rows: rows.rows.map((x) => ({ name: x.name, href: unitHref(x.id), first: x.first, fund: x.fund, firstAmount: Number(x.first_cents ?? 0), gifts: x.gifts, total: Number(x.total ?? 0) }))
		};
	}
};

const giversToCheckOn: StandardReport = {
	id: 'givers-to-check-on',
	section: 'giving',
	title: 'Givers to check on',
	description: 'Gave in the year before the last 90 days, and nothing in the last 90 days',
	visible: giving,
	usesRange: false,
	async run() {
		const w = lapsedWindow(today());
		const rows = await db.execute<{ id: string; name: string; last: string; gifts: number; cents: string }>(sql`
			select gu.id, gu.name,
				(select max(c.gift_date)::text from contribution c where c.giving_unit_id = gu.id and ${COUNTED}) as last,
				count(*)::int as gifts, sum(c.amount_cents) as cents
			from giving_unit gu join contribution c on c.giving_unit_id = gu.id and ${COUNTED} and c.gift_date between ${sqlDate(w.gaveFrom)} and ${sqlDate(w.gaveTo)}
			where gu.deleted_at is null and gu.active
				and not exists (select 1 from contribution c2 where c2.giving_unit_id = gu.id and c2.deleted_at is null and c2.gift_date between ${sqlDate(w.quietFrom)} and ${sqlDate(w.quietTo)})
			group by gu.id, gu.name
			order by last desc, gu.name`);
		return {
			id: 'givers-to-check-on',
			title: 'Givers to check on',
			note: 'For pastoral care, not collections.',
			subtitle: `Gave between ${longDate(w.gaveFrom)} and ${longDate(w.gaveTo)}, and nothing since ${longDate(w.quietFrom)}`,
			range: null,
			giving: true,
			columns: [
				{ key: 'name', label: 'Giver', type: 'name', giving: true, hrefKey: 'href' },
				{ key: 'last', label: 'Last gift', type: 'date', giving: true },
				{ key: 'gifts', label: 'Gifts in the year before', type: 'int', giving: true },
				{ key: 'amount', label: 'Given in the year before', type: 'cents', giving: true }
			],
			rows: rows.rows.map((x) => ({ name: x.name, href: unitHref(x.id), last: x.last, gifts: x.gifts, amount: Number(x.cents ?? 0) }))
		};
	}
};

// ---------------------------------------------------------------------------
// People and data health
// ---------------------------------------------------------------------------

const MISSING = 'Missing';

const missingInformation: StandardReport = {
	id: 'missing-information',
	section: 'people',
	title: 'Missing information',
	description: 'Members and attenders with no birth date, address, phone or email, and members with no baptism record',
	visible: people,
	usesRange: false,
	async run(a) {
		const spiritual = can(a, 'spiritual.view');
		const rows = await db.execute<{ id: string; name: string; status: string; birth: boolean; address: boolean; phone: boolean; email: boolean; baptism: boolean }>(sql`
			select * from (
				select p.id, ${NAME} as name, ${statusSql()} as status,
					p.birth_date is null as birth,
					(coalesce(p.address1, h.address1) is null) as address,
					(p.mobile_phone is null and h.home_phone is null) as phone,
					p.email is null as email,
					not exists (select 1 from spiritual_record s where s.person_id = p.id and s.deleted_at is null and s.type = 'baptism') as baptism,
					p.last_name, p.first_name
				from person p left join household h on h.id = p.household_id and h.deleted_at is null
				where p.deleted_at is null and p.deceased_date is null and not p.account_placeholder
			) x
			where x.status in ('member', 'non_resident_member', 'attender')
				and (x.birth or x.address or x.phone or x.email ${spiritual ? sql`or (x.baptism and x.status in ('member', 'non_resident_member'))` : sql``})
			order by x.last_name, x.first_name`);
		// The Edit page for those who can edit; the person's page for the others.
		const fix = (id: string) => (can(a, 'people.edit') ? `/members/${id}/edit` : `/members/${id}`);
		const out = rows.rows.map((x) => {
			const member = x.status === 'member' || x.status === 'non_resident_member';
			return {
				name: x.name,
				href: `/members/${x.id}`,
				status: STATUS_LABEL[x.status as PersonStatus] ?? x.status,
				// Each "Missing" links to the Edit page; a cell with nothing missing has no link.
				...Object.fromEntries((['birth', 'address', 'phone', 'email'] as const).map((k) => [`${k}Href`, x[k] ? fix(x.id) : null])),
				baptismHref: member && x.baptism ? fix(x.id) : null,
				birth: x.birth ? MISSING : '',
				address: x.address ? MISSING : '',
				phone: x.phone ? MISSING : '',
				email: x.email ? MISSING : '',
				baptism: member && x.baptism ? MISSING : ''
			};
		});
		const count = (k: keyof (typeof out)[number]) => out.filter((x) => x[k] === MISSING).length;
		return {
			id: 'missing-information',
			title: 'Missing information',
			subtitle: `${count('birth')} without a birth date, ${count('address')} without an address, ${count('phone')} without a phone, ${count('email')} without an email${spiritual ? `, ${count('baptism')} members without a baptism record` : ''}. Each "Missing" opens the person's Edit page.`,
			range: null,
			columns: [
				{ key: 'name', label: 'Name', type: 'name', hrefKey: 'href' },
				{ key: 'status', label: 'Status', type: 'text' },
				{ key: 'birth', label: 'Birth date', type: 'text', hrefKey: 'birthHref' },
				{ key: 'address', label: 'Address', type: 'text', hrefKey: 'addressHref' },
				{ key: 'phone', label: 'Phone', type: 'text', hrefKey: 'phoneHref' },
				{ key: 'email', label: 'Email', type: 'text', hrefKey: 'emailHref' },
				{ key: 'baptism', label: 'Baptism record', type: 'text', hrefKey: 'baptismHref', needs: ['spiritual.view'] }
			],
			rows: out
		};
	}
};

// ---------------------------------------------------------------------------
// The list, and the one way to run them
// ---------------------------------------------------------------------------

export const STANDARD_REPORTS: StandardReport[] = [
	roll,
	receivedDismissed,
	salvationsBaptisms,
	visitorFunnel,
	visitationActivity,
	sundaySchoolClasses,
	missingLately,
	givingByFund,
	giversByMonth,
	faithPromise,
	firstTimeGivers,
	giversToCheckOn,
	missingInformation
];

/** The standard reports this person may open, in section order. */
export function standardReportsFor(a: Actor): StandardReport[] {
	return STANDARD_REPORTS.filter((r) => r.visible(a));
}

export function findStandardReport(id: string): StandardReport | undefined {
	return STANDARD_REPORTS.find((r) => r.id === id);
}

/**
 * Runs a standard report for whoever asked: 404 for an unknown id, 403 when they can't see it. Totals
 * are filled in, columns they can't see are dropped (forViewer), and the run is audited (every export;
 * on screen and through MCP when it includes giving).
 */
export async function runStandardReport(actor: Actor | null, id: string, range: DateRange | null, output: ReportOutput): Promise<ReportResult> {
	const a = requireAny(actor);
	const r = findStandardReport(id);
	if (!r) error(404, 'There is no report by that name.');
	if (!r.visible(a)) error(403, 'Your role does not allow this report.');
	const result = forViewer(a, withTotals(await r.run(a, r.usesRange ? rangeOf(range) : null)));
	await auditReport(a, result, output);
	return result;
}

/** For the page head: "This year: January 1 to December 31, 2026". */
export function rangeLine(r: DateRange | null) {
	return r ? rangeText(r) : `As of ${longDate(today())}`;
}
