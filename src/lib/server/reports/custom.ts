/**
 * Custom reports (reports.md part 2). A report is a stored definition (subject, filters, columns, group,
 * sort, shared roles) that runs fresh each time for whoever opens it:
 *
 * - The filters are the list filter bar's JSON (listFiltersSchema, applied by personFilterSql, the same
 *   code as the people list and saved lists), plus group or class, missing information, a few filters per
 *   subject, and a date field with a relative range ("This year") that moves with time.
 * - Columns, grouping, sorting and date fields are whitelisted keys (src/lib/reportFields.ts). Each key
 *   has its own SQL here; nothing a person types becomes SQL. There is no SQL editor.
 * - Permissions are checked every run, for whoever runs it: the subject (403 when they can't see it),
 *   then column by column (forViewer drops giving and spiritual columns with a reason). Grouping or
 *   sorting by a column they can't see is dropped too, so group labels and order can't leak it.
 * - Running a report with giving columns is audited; exports always are (auditReport).
 */
import { error } from '@sveltejs/kit';
import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../audit';
import { can, requireAny, type Actor } from '../actor';
import { listFiltersSchema, personFilterSql } from '../services/people';
import { tagFilterSql } from '../services/tags';
import { baptismStatusSql, statusSql, today } from '../services/common';
import { renderTypst } from '../services/pdf';
import { auditReport, canSeeColumn, forViewer, withTotals, type ReportOutput } from './output';
import { cellText, RANGE_PRESETS, resolveRange, type Cell, type DateRange, type ReportColumn, type ReportGroup, type ReportResult, type ReportRow } from '#lib/reports';
import {
	BUILDER_ANY,
	CUSTOM_PREFIX,
	DATE_FIELDS,
	FIELDS,
	MISSING,
	SUBJECT_FILTERS,
	SUBJECT_LABEL,
	SUBJECTS,
	subjectVisible,
	type FieldDef,
	type ReportDefinition,
	type ReportFilters,
	type Subject
} from '#lib/reportFields';
import { STATUS_LABEL, EVENT_SHORT } from '#lib/churchbook';
import { OUTCOME_LABEL, OUTCOMES, SOURCE_LABEL } from '#lib/visitation';
import { sortRows, type SortType } from '#lib/sort';
import { familyName, labelSheets, AVERY_5160, type MailingLabel } from '#lib/labels';

/** The most rows a report returns (a church book is a few thousand people). */
export const MAX_ROWS = 5000;
export const PREVIEW_ROWS = 50;

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

const uuid = z.string().uuid();
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const fieldKey = z.string().regex(/^[A-Za-z]+$|^custom:[a-z0-9_]+$/, 'Not a field.');

export const reportFiltersSchema = listFiltersSchema
	.omit({ sort: true, limit: true })
	.extend({
		groupId: uuid.optional(),
		missing: z.array(z.enum(MISSING)).max(MISSING.length).optional(),
		date: z.object({ field: z.string().regex(/^[A-Za-z]+$/), preset: z.enum(RANGE_PRESETS), from: iso.optional(), to: iso.optional() }).optional(),
		fundId: uuid.optional(),
		method: z.enum(['cash', 'check', 'other', 'noncash']).optional(),
		outcome: z.enum(OUTCOMES).optional(),
		recordType: z.enum(['salvation', 'baptism']).optional(),
		serviceId: uuid.optional()
	})
	.strict();

export const reportDefinitionSchema = z
	.object({
		name: z.string().trim().min(1, 'Give the report a name.').max(120),
		description: z.preprocess((v) => (v === '' ? null : v), z.string().trim().max(500).nullable().optional()),
		subject: z.enum(SUBJECTS),
		filters: z.preprocess((v) => v ?? {}, reportFiltersSchema),
		columns: z.array(fieldKey).min(1, 'Choose at least one column.').max(30),
		groupBy: z.preprocess((v) => (v === '' ? null : v), fieldKey.nullable().optional()),
		sort: z.object({ key: fieldKey, dir: z.enum(['asc', 'desc']) }).nullable().optional(),
		sharedRoles: z.array(z.string().regex(/^[a-z0-9_-]+$/).max(60)).max(30).optional()
	})
	.superRefine((d, ctx) => {
		const keys = new Set(FIELDS[d.subject].map((f) => f.key));
		const known = (k: string) => keys.has(k) || (d.subject === 'people' && k.startsWith(CUSTOM_PREFIX));
		d.columns.forEach((k, i) => {
			if (!known(k)) ctx.addIssue({ code: 'custom', path: ['columns', i], message: `${SUBJECT_LABEL[d.subject]} reports have no field "${k}".` });
		});
		if (new Set(d.columns).size !== d.columns.length) ctx.addIssue({ code: 'custom', path: ['columns'], message: 'A column is listed twice.' });
		if (d.groupBy && !FIELDS[d.subject].some((f) => f.key === d.groupBy && f.group)) ctx.addIssue({ code: 'custom', path: ['groupBy'], message: 'That field cannot group a report.' });
		if (d.sort && !d.columns.includes(d.sort.key)) ctx.addIssue({ code: 'custom', path: ['sort'], message: 'Sort by one of the report’s columns.' });
		if (d.filters.date && !DATE_FIELDS[d.subject].some((f) => f.key === d.filters.date!.field)) ctx.addIssue({ code: 'custom', path: ['filters', 'date'], message: 'That date cannot filter this report.' });
	});

type Def = z.infer<typeof reportDefinitionSchema>;
type Filters = z.infer<typeof reportFiltersSchema>;

// ---------------------------------------------------------------------------
// The whitelist: each field's SQL, per subject
// ---------------------------------------------------------------------------

interface FieldSql {
	sql: SQL;
	/** Turns the database value into a cell (labels for codes, text for arrays). */
	map?: (v: unknown) => Cell;
}

const label = (m: Record<string, string>) => (v: unknown) => (v === null || v === undefined ? null : (m[String(v)] ?? String(v)));
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const yesNo = (v: unknown) => (v === null || v === undefined ? null : v ? 'Yes' : 'No');
const ROLE_LABEL: Record<string, string> = { head: 'Head', spouse: 'Spouse', child: 'Child', other: 'Other' };
const GENDER_LABEL: Record<string, string> = { male: 'Male', female: 'Female' };
const BAPTISM_LABEL: Record<string, string> = { yes: 'Baptized here', yes_elsewhere: 'Baptized elsewhere', none: 'No record' };
const METHOD_LABEL: Record<string, string> = { cash: 'Cash', check: 'Check', other: 'Other', noncash: 'Noncash' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const personName = (alias = 'p') => sql.raw(`coalesce(${alias}.preferred_name, ${alias}.first_name) || ' ' || ${alias}.last_name`);
/** A person's address: their own when set, else the household's. */
const addr = (part: 'address1' | 'address2' | 'city' | 'state' | 'postal_code') => sql.raw(`(case when p.address1 is not null then p.${part} else h.${part} end)`);
const fullAddress = sql`concat_ws(', ', ${addr('address1')}, ${addr('address2')})`;
const envelopeFor = (who: SQL) => sql`(select ea.envelope_number from giving_unit gu join envelope_assignment ea on ea.giving_unit_id = gu.id and ea.end_date is null
	where gu.deleted_at is null and ${who} order by gu.kind = 'individual' desc limit 1)`;
const groupNames = (kind: 'class' | 'other') => sql`(select string_agg(distinct g.name, ', ') from group_member gm join "group" g on g.id = gm.group_id
	where gm.person_id = p.id and gm.left_on is null and g.deleted_at is null and ${kind === 'class' ? sql`g.kind = 'class'` : sql`g.kind <> 'class'`})`;
const tagNames = (kind: 'person' | 'household', alias: string) =>
	kind === 'person'
		? sql.raw(`(select string_agg(t.name, ', ' order by t.name) from person_tag x join tag t on t.id = x.tag_id where x.person_id = ${alias}.id)`)
		: sql.raw(`(select string_agg(t.name, ', ' order by t.name) from household_tag x join tag t on t.id = x.tag_id where x.household_id = ${alias}.id)`);
const baptismDate = sql`(select s.event_date from spiritual_record s where s.person_id = p.id and s.deleted_at is null and s.type = 'baptism' order by s.event_date desc nulls last limit 1)`;
const savedDate = sql`(select s.event_date from spiritual_record s where s.person_id = p.id and s.deleted_at is null and s.type = 'salvation' order by s.event_date desc nulls last limit 1)`;
/** The latest received and dismissed events, as on the people list. */
const ROLL_JOINS = sql`
	left join lateral (select e.event_date, e.type from membership_event e where e.person_id = p.id and e.deleted_at is null and e.type like 'received_%' order by e.event_date desc, e.created_at desc limit 1) r on true
	left join lateral (select e.event_date, e.type from membership_event e where e.person_id = p.id and e.deleted_at is null and e.type like 'dismissed_%' order by e.event_date desc, e.created_at desc limit 1) d on true`;

interface SubjectSql {
	from: SQL;
	where: SQL[];
	order: SQL;
	fields: Record<string, FieldSql>;
	/** Link fields always selected: they ride along with the columns that point at them. */
	hrefs: Record<string, SQL>;
	dates: Record<string, SQL>;
	/** The row's person and household, for mailing labels. */
	ids?: { person?: SQL; household?: SQL };
}

/**
 * Documents as counts only (documents.md): the People documents on a person or household (Leaders and
 * Pastor only ones are never counted here), and the count by category ("Letter 2, Form 1"). A report
 * never opens a document.
 */
const docWhere = (col: 'person_id' | 'household_id', id: SQL) => sql`dc.${sql.raw(col)} = ${id} and dc.deleted_at is null and dc.visibility = 'people'`;
const documentCount = (col: 'person_id' | 'household_id', id: SQL) => sql`(select count(*)::int from document dc where ${docWhere(col, id)})`;
const documentCategories = (col: 'person_id' | 'household_id', id: SQL) =>
	sql`(select string_agg(x.category || ' ' || x.n, ', ' order by x.category) from (select dc.category, count(*) as n from document dc where ${docWhere(col, id)} group by dc.category) x)`;

const PEOPLE: SubjectSql = {
	from: sql`person p left join household h on h.id = p.household_id and h.deleted_at is null ${ROLL_JOINS}`,
	where: [sql`p.deleted_at is null`, sql`not p.account_placeholder`],
	order: sql`p.last_name, coalesce(p.preferred_name, p.first_name)`,
	fields: {
		name: { sql: personName() },
		firstName: { sql: sql`coalesce(p.preferred_name, p.first_name)` },
		lastName: { sql: sql`p.last_name` },
		status: { sql: statusSql(), map: label(STATUS_LABEL) },
		household: { sql: sql`h.name` },
		householdRole: { sql: sql`p.household_role`, map: label(ROLE_LABEL) },
		gender: { sql: sql`p.gender`, map: label(GENDER_LABEL) },
		birthDate: { sql: sql`p.birth_date` },
		age: { sql: sql`date_part('year', age(p.birth_date))::int`, map: num },
		birthMonth: { sql: sql`extract(month from p.birth_date)::int`, map: (v) => (v ? MONTHS[Number(v) - 1] : null) },
		weddingDate: { sql: sql`p.wedding_date` },
		email: { sql: sql`p.email` },
		mobilePhone: { sql: sql`p.mobile_phone` },
		homePhone: { sql: sql`h.home_phone` },
		address: { sql: sql`nullif(${fullAddress}, '')` },
		city: { sql: addr('city') },
		state: { sql: addr('state') },
		postalCode: { sql: addr('postal_code') },
		firstVisitDate: { sql: sql`p.first_visit_date` },
		firstVisitMonth: { sql: sql`to_char(p.first_visit_date, 'YYYY-MM')` },
		receivedDate: { sql: sql`r.event_date` },
		receivedHow: { sql: sql`r.type`, map: label(EVENT_SHORT) },
		dismissedDate: { sql: sql`d.event_date` },
		class: { sql: groupNames('class') },
		groups: { sql: groupNames('other') },
		tags: { sql: tagNames('person', 'p') },
		documents: { sql: documentCount('person_id', sql`p.id`), map: num },
		documentCategories: { sql: documentCategories('person_id', sql`p.id`) },
		savedDate: { sql: savedDate },
		baptismDate: { sql: baptismDate },
		baptized: { sql: baptismStatusSql(), map: label(BAPTISM_LABEL) },
		envelope: { sql: envelopeFor(sql`(gu.person_id = p.id or (gu.kind = 'household' and gu.household_id = p.household_id))`) },
		count: { sql: sql`1`, map: num }
	},
	hrefs: { personHref: sql`'/members/' || p.id`, editHref: sql`'/members/' || p.id || '/edit'`, householdHref: sql`case when h.id is not null then '/households/' || h.id end` },
	dates: { firstVisitDate: sql`p.first_visit_date`, receivedDate: sql`r.event_date`, dismissedDate: sql`d.event_date`, createdAt: sql`p.created_at::date` },
	ids: { person: sql`p.id`, household: sql`p.household_id` }
};

const HOUSEHOLDS: SubjectSql = {
	from: sql`household h left join lateral (select hp.last_name from person hp where hp.household_id = h.id and hp.deleted_at is null and hp.household_role = 'head' order by hp.created_at limit 1) hd on true`,
	where: [sql`h.deleted_at is null`, sql`exists (select 1 from person m where m.household_id = h.id and m.deleted_at is null)`],
	order: sql`h.name`,
	fields: {
		name: { sql: sql`h.name` },
		familyName: { sql: sql`json_build_array(h.name, hd.last_name)::text`, map: (v) => (v ? familyName(...(JSON.parse(String(v)) as [string | null, string | null])) : null) },
		address: { sql: sql`nullif(concat_ws(', ', h.address1, h.address2), '')` },
		city: { sql: sql`h.city` },
		state: { sql: sql`h.state` },
		postalCode: { sql: sql`h.postal_code` },
		homePhone: { sql: sql`h.home_phone` },
		members: { sql: sql`(select count(*)::int from person m where m.household_id = h.id and m.deleted_at is null and m.deceased_date is null)`, map: num },
		memberNames: { sql: sql`(select string_agg(coalesce(m.preferred_name, m.first_name), ', ' order by m.household_role = 'head' desc, m.household_role = 'spouse' desc, m.birth_date nulls last) from person m where m.household_id = h.id and m.deleted_at is null and m.deceased_date is null)` },
		tags: { sql: tagNames('household', 'h') },
		documents: { sql: documentCount('household_id', sql`h.id`), map: num },
		documentCategories: { sql: documentCategories('household_id', sql`h.id`) },
		envelope: { sql: envelopeFor(sql`gu.kind = 'household' and gu.household_id = h.id`) }
	},
	hrefs: { householdHref: sql`'/households/' || h.id` },
	dates: {},
	ids: { household: sql`h.id` }
};

const GIFTS: SubjectSql = {
	from: sql`contribution c join fund f on f.id = c.fund_id left join giving_unit gu on gu.id = c.giving_unit_id`,
	where: [sql`c.deleted_at is null`],
	order: sql`c.gift_date, gu.name nulls last`,
	fields: {
		giftDate: { sql: sql`c.gift_date` },
		month: { sql: sql`to_char(c.gift_date, 'YYYY-MM')` },
		year: { sql: sql`extract(year from c.gift_date)::int::text` },
		giver: { sql: sql`coalesce(gu.name, 'Loose offering')` },
		envelope: { sql: sql`c.envelope_number` },
		fund: { sql: sql`f.name` },
		method: { sql: sql`c.method`, map: label(METHOD_LABEL) },
		checkNumber: { sql: sql`c.check_number` },
		amount: { sql: sql`c.amount_cents`, map: num },
		count: { sql: sql`1`, map: num }
	},
	hrefs: {},
	dates: { giftDate: sql`c.gift_date` }
};

const VISITS: SubjectSql = {
	from: sql`visit v left join person p on p.id = v.person_id left join household h on h.id = coalesce(v.household_id, p.household_id)`,
	where: [sql`v.deleted_at is null`, sql`v.source <> 'letter'`, sql`(p.id is null or p.deleted_at is null)`],
	order: sql`v.visit_date desc, v.created_at desc`,
	fields: {
		visitDate: { sql: sql`v.visit_date` },
		month: { sql: sql`to_char(v.visit_date, 'YYYY-MM')` },
		name: { sql: sql`coalesce(${personName()}, h.name)` },
		household: { sql: sql`h.name` },
		outcomes: { sql: sql`array_to_string(v.outcomes, ',')`, map: (v) => (v ? String(v).split(',').map((o) => OUTCOME_LABEL[o as keyof typeof OUTCOME_LABEL] ?? o).join(', ') : null) },
		workers: { sql: sql`(select string_agg(w->>'name', ', ') from jsonb_array_elements(v.workers) w)` },
		worker: { sql: sql`v.workers->0->>'name'` },
		source: { sql: sql`v.source`, map: label(SOURCE_LABEL) },
		nextStep: { sql: sql`v.next_step` },
		nextStepDue: { sql: sql`v.next_step_due` },
		count: { sql: sql`1`, map: num }
	},
	hrefs: { personHref: sql`case when p.id is not null then '/members/' || p.id else '/households/' || h.id end` },
	dates: { visitDate: sql`v.visit_date` }
};

const SPIRITUAL: SubjectSql = {
	from: sql`spiritual_record s join person p on p.id = s.person_id left join household h on h.id = p.household_id`,
	where: [sql`s.deleted_at is null`, sql`p.deleted_at is null`],
	order: sql`s.event_date nulls last, p.last_name`,
	fields: {
		type: { sql: sql`s.type`, map: label({ salvation: 'Salvation', baptism: 'Baptism' }) },
		eventDate: { sql: sql`s.event_date` },
		month: { sql: sql`to_char(s.event_date, 'YYYY-MM')` },
		year: { sql: sql`extract(year from s.event_date)::int::text` },
		name: { sql: personName() },
		status: { sql: statusSql(), map: label(STATUS_LABEL) },
		household: { sql: sql`h.name` },
		place: { sql: sql`s.place` },
		byWhom: { sql: sql`s.by_whom` },
		elsewhere: { sql: sql`s.elsewhere`, map: yesNo },
		count: { sql: sql`1`, map: num }
	},
	hrefs: { personHref: sql`'/members/' || p.id` },
	dates: { eventDate: sql`s.event_date` }
};

const ATTENDANCE: SubjectSql = {
	from: sql`service_count sc left join service sv on sv.id = sc.service_id`,
	where: [],
	order: sql`sc.count_date, sv.sort_order nulls last, sc.special_name`,
	fields: {
		countDate: { sql: sql`sc.count_date` },
		month: { sql: sql`to_char(sc.count_date, 'YYYY-MM')` },
		year: { sql: sql`extract(year from sc.count_date)::int::text` },
		weekday: { sql: sql`extract(dow from sc.count_date)::int`, map: (v) => (v === null || v === undefined ? null : WEEKDAY[Number(v)]) },
		service: { sql: sql`coalesce(sv.name, sc.special_name)` },
		total: { sql: sql`sc.total`, map: num },
		children: { sql: sql`sc.children`, map: num },
		visitors: { sql: sql`sc.visitors`, map: num },
		note: { sql: sql`sc.note` }
	},
	hrefs: {},
	dates: { countDate: sql`sc.count_date` }
};

const SOURCES: Record<Subject, SubjectSql> = { people: PEOPLE, households: HOUSEHOLDS, gifts: GIFTS, visits: VISITS, spiritual: SPIRITUAL, attendance: ATTENDANCE };

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

const PERSON_KEYS = ['q', 'status', 'gender', 'birthdayMonth', 'ageMin', 'ageMax', 'householdRole', 'customKey', 'customValue', 'tags', 'receivedFrom', 'receivedTo'] as const;
const hasPersonFilter = (f: Filters) => PERSON_KEYS.some((k) => f[k] !== undefined && f[k] !== '');

/**
 * The range a stored date filter covers on `on` (today): "This year" saved in 2026 means 2027 when run
 * in 2027. A run can ask for another range instead. No date filter: no range.
 */
export function effectiveRange(f: Pick<Filters, 'date'>, on: string, override?: DateRange | null): DateRange | null {
	if (!f.date) return null;
	if (override) return override;
	return resolveRange(f.date.preset, on, { from: f.date.from, to: f.date.to });
}

function filterSql(a: Actor, subject: Subject, f: Filters, range: DateRange | null, notes: string[]): SQL[] {
	const where: SQL[] = [];
	const offered = SUBJECT_FILTERS[subject];
	const src = SOURCES[subject];
	if (offered.includes('person')) where.push(...personFilterSql(a, f));
	if (offered.includes('household')) {
		if (f.q) where.push(sql`h.name ilike ${'%' + f.q.replace(/[%_\\]/g, (c) => '\\' + c) + '%'}`);
		const t = f.tags ? tagFilterSql('household', 'h', f.tags.split(',').map((s) => s.trim()).filter(Boolean), f.tagMode ?? 'all') : null;
		if (t) where.push(t);
		// The people filters on a household report: someone who lives there matches them.
		const personOnly = { ...f, q: undefined, tags: undefined };
		if (hasPersonFilter(personOnly)) {
			const conds = personFilterSql(a, personOnly);
			if (conds.length) where.push(sql`exists (select 1 from person p where p.household_id = h.id and p.deleted_at is null and ${sql.join(conds, sql` and `)})`);
		}
	}
	if (f.groupId && offered.includes('group')) {
		const member = (who: SQL) => sql`exists (select 1 from group_member gm where gm.group_id = ${f.groupId} and gm.left_on is null and gm.person_id = ${who})`;
		where.push(subject === 'households' ? sql`exists (select 1 from person p2 where p2.household_id = h.id and p2.deleted_at is null and ${member(sql`p2.id`)})` : member(sql`p.id`));
	}
	for (const m of f.missing ?? []) {
		if (!offered.includes('missing')) break;
		if (subject === 'households') {
			if (m === 'address') where.push(sql`h.address1 is null`);
			if (m === 'phone') where.push(sql`h.home_phone is null`);
			continue;
		}
		if (m === 'birthDate') where.push(sql`p.birth_date is null`);
		if (m === 'address') where.push(sql`${addr('address1')} is null`);
		if (m === 'phone') where.push(sql`p.mobile_phone is null and h.home_phone is null`);
		if (m === 'email') where.push(sql`p.email is null`);
		if (m === 'baptism') {
			// Whether someone has a baptism record is a spiritual record: without spiritual.view the filter is left out.
			if (can(a, 'spiritual.view')) where.push(sql`not exists (select 1 from spiritual_record s where s.person_id = p.id and s.deleted_at is null and s.type = 'baptism')`);
			else notes.push('The "no baptism record" filter was left out because you can’t see spiritual records.');
		}
	}
	if (f.fundId && offered.includes('fund')) where.push(sql`c.fund_id = ${f.fundId}`);
	if (f.method && offered.includes('method')) where.push(sql`c.method = ${f.method}`);
	if (f.outcome && offered.includes('outcome')) where.push(sql`${f.outcome} = any(v.outcomes)`);
	if (f.recordType && offered.includes('recordType')) where.push(sql`s.type = ${f.recordType}`);
	if (f.serviceId && offered.includes('service')) where.push(sql`sc.service_id = ${f.serviceId}`);
	if (f.date && range) {
		const col = src.dates[f.date.field];
		if (col) where.push(sql`${col} between ${range.from}::date and ${range.to}::date`);
	}
	return where;
}

// ---------------------------------------------------------------------------
// Columns, then running
// ---------------------------------------------------------------------------

interface ColumnPlan extends ReportColumn {
	expr: FieldSql;
}

/** A whitelisted field as a report column (custom fields aside), or null for a key the subject lacks. */
export function fieldColumn(subject: Subject, key: string): ReportColumn | null {
	const f = FIELDS[subject].find((x) => x.key === key) as FieldDef | undefined;
	if (!f || !SOURCES[subject].fields[key]) return null;
	return { key: f.key, label: f.label, type: f.type, giving: f.giving, needs: f.needs, total: f.total, hrefKey: f.hrefKey && SOURCES[subject].hrefs[f.hrefKey] ? f.hrefKey : undefined };
}

async function customFieldDefs() {
	return db.select({ key: schema.customField.key, label: schema.customField.label, type: schema.customField.type }).from(schema.customField).where(eq(schema.customField.active, true));
}

/** The report's columns with their SQL. Custom fields that were removed since are skipped. */
async function planColumns(def: Def): Promise<ColumnPlan[]> {
	const src = SOURCES[def.subject];
	const custom = def.columns.some((k) => k.startsWith(CUSTOM_PREFIX)) ? await customFieldDefs() : [];
	const out: ColumnPlan[] = [];
	for (const key of def.columns) {
		if (key.startsWith(CUSTOM_PREFIX)) {
			const cf = custom.find((c) => c.key === key.slice(CUSTOM_PREFIX.length));
			if (!cf) continue;
			const type = cf.type === 'date' ? 'date' : 'text';
			out.push({ key, label: cf.label, type, hrefKey: undefined, expr: { sql: sql`p.custom ->> ${cf.key}`, map: cf.type === 'boolean' ? (v) => (v === null || v === undefined ? null : v === 'true' ? 'Yes' : 'No') : undefined } });
			continue;
		}
		const c = fieldColumn(def.subject, key);
		const e = src.fields[key];
		if (!c || !e) error(400, `Unknown field "${key}".`);
		out.push({ ...c, expr: e });
	}
	return out;
}

const SORT_TYPE: Record<string, SortType> = { text: 'text', name: 'name', int: 'number', cents: 'number', percent: 'number', days: 'number', date: 'date', month: 'text' };

interface Built {
	result: ReportResult;
	total: number;
	ids: { person: string | null; household: string | null }[];
}

/**
 * Runs a definition for `a`: the subject check (403), the filters, the columns (with the group and sort
 * dropped when `a` can't see them), then withTotals and forViewer. `limit` caps the rows returned
 * (the preview); `total` is the full count.
 */
async function build(a: Actor, id: string, def: Def, opts: { range?: DateRange | null; limit?: number } = {}): Promise<Built> {
	if (!subjectVisible(a.perms, def.subject)) error(403, `Your role can't see ${SUBJECT_LABEL[def.subject].toLowerCase()}.`);
	const src = SOURCES[def.subject];
	const notes: string[] = [];
	const range = effectiveRange(def.filters, today(), opts.range ?? null);
	const cols = await planColumns(def);
	// Grouping or sorting by a column the viewer can't see would show it anyway: leave those out.
	const groupField = def.groupBy ? (FIELDS[def.subject].find((f) => f.key === def.groupBy) ?? null) : null;
	const groupOk = groupField && canSeeColumn(a, { key: groupField.key, label: groupField.label, type: groupField.type, giving: groupField.giving, needs: groupField.needs });
	if (groupField && !groupOk) notes.push('The grouping was left out because you can’t see that column.');
	const sortCol = def.sort ? cols.find((c) => c.key === def.sort!.key) : undefined;
	const sortOk = sortCol && canSeeColumn(a, sortCol);

	const where = [...src.where, ...filterSql(a, def.subject, def.filters, range, notes)];
	const selected: { alias: string; key: string; expr: FieldSql }[] = cols.map((c, i) => ({ alias: `f${i}`, key: c.key, expr: c.expr }));
	if (groupOk && !selected.some((s) => s.key === groupField!.key)) selected.push({ alias: 'fg', key: `__group`, expr: src.fields[groupField!.key] });
	const hrefKeys = [...new Set(cols.map((c) => c.hrefKey).filter((k): k is string => !!k))];
	const selectList = [
		...selected.map((s) => sql`${s.expr.sql} as ${sql.raw(`"${s.alias}"`)}`),
		...hrefKeys.map((k, i) => sql`${src.hrefs[k]} as ${sql.raw(`"h${i}"`)}`),
		sql`${src.ids?.person ?? sql`null`} as "__person"`,
		sql`${src.ids?.household ?? sql`null`} as "__household"`,
		sql`count(*) over () as "__total"`
	];
	const res = await db.execute<Record<string, unknown>>(sql`
		select ${sql.join(selectList, sql`, `)}
		from ${src.from}
		${where.length ? sql`where ${sql.join(where, sql` and `)}` : sql``}
		order by ${src.order}
		limit ${Math.min(opts.limit ?? MAX_ROWS, MAX_ROWS)}`);
	const total = res.rows.length ? Number(res.rows[0].__total) : 0;
	let rows: (ReportRow & { __group?: Cell })[] = res.rows.map((r) => {
		const row: ReportRow & { __group?: Cell } = {};
		for (const s of selected) {
			const v = r[s.alias];
			const cell = s.expr.map ? s.expr.map(v) : v === null || v === undefined ? null : v instanceof Date ? v.toISOString().slice(0, 10) : (v as Cell);
			if (s.key === '__group') row.__group = cell;
			else row[s.key] = cell;
		}
		hrefKeys.forEach((k, i) => (row[k] = (r[`h${i}`] as string | null) ?? null));
		return row;
	});
	const ids = res.rows.map((r) => ({ person: (r.__person as string | null) ?? null, household: (r.__household as string | null) ?? null }));
	if (sortOk) rows = sortRows(rows, (r) => r[sortCol!.key], SORT_TYPE[sortCol!.type] ?? 'text', def.sort!.dir);

	let groups: ReportGroup[] | undefined;
	if (groupOk) {
		const gkey = groupField!.key;
		const valueOf = (r: ReportRow & { __group?: Cell }) => (def.columns.includes(gkey) ? r[gkey] : r.__group) ?? null;
		const map = new Map<string, { value: Cell; rows: ReportRow[] }>();
		for (const r of rows) {
			const v = valueOf(r);
			const k = v === null ? '' : String(v);
			if (!map.has(k)) map.set(k, { value: v, rows: [] });
			map.get(k)!.rows.push(r);
		}
		const ordered = sortRows([...map.values()], (g) => g.value, SORT_TYPE[groupField!.type] ?? 'text', 'asc');
		groups = ordered.map((g) => ({ label: g.value === null || g.value === '' ? `No ${groupField!.label.toLowerCase()}` : cellText(groupField!.type, g.value), rows: g.rows, totals: {} }));
		rows = groups.flatMap((g) => g.rows);
	}
	for (const r of rows) delete r.__group;

	const columns: ReportColumn[] = cols.map(({ expr: _e, ...c }) => c);
	const result: ReportResult = forViewer(
		a,
		withTotals({
			id,
			title: def.name,
			subtitle: [SUBJECT_LABEL[def.subject], def.description].filter(Boolean).join(' · '),
			note: notes.length ? notes.join(' ') : undefined,
			range,
			columns,
			rows,
			groups,
			giving: columns.some((c) => c.giving) || def.subject === 'gifts'
		})
	);
	return { result, total, ids };
}

// ---------------------------------------------------------------------------
// Saved reports
// ---------------------------------------------------------------------------

export interface CustomReportSummary {
	id: string;
	name: string;
	description: string | null;
	subject: Subject;
	ownerName: string;
	ownerUserId: string;
	sharedRoles: string[];
	updatedAt: string;
}

type ReportRowDb = typeof schema.report.$inferSelect;

function toDef(r: ReportRowDb): Def {
	return reportDefinitionSchema.parse({ name: r.name, description: r.description, subject: r.subject, filters: r.filters, columns: r.columns, groupBy: r.groupBy, sort: r.sort, sharedRoles: r.sharedRoles });
}

const isMine = (a: Actor, r: ReportRowDb) => r.ownerUserId === a.userId;
const sharedWithMe = (a: Actor, r: ReportRowDb) => r.sharedRoles.some((k) => a.roleKeys.includes(k));

/** A saved report the actor may open: theirs, or shared with one of their roles. 404 otherwise. */
async function loadReport(a: Actor, id: string, opts: { own?: boolean } = {}) {
	if (!z.string().uuid().safeParse(id).success) error(404, 'Report not found.');
	const [r] = await db.select().from(schema.report).where(and(eq(schema.report.id, id), isNull(schema.report.deletedAt)));
	if (!r || !(isMine(a, r) || (!opts.own && sharedWithMe(a, r)))) error(404, 'Report not found.');
	return r;
}

/** My reports and Church reports (shared with one of my roles), each only for subjects I can see. */
export async function listCustomReports(actor: Actor | null): Promise<{ mine: CustomReportSummary[]; shared: CustomReportSummary[] }> {
	const a = requireAny(actor, ...BUILDER_ANY);
	const rows = await db
		.select({ r: schema.report, ownerName: schema.user.name })
		.from(schema.report)
		.innerJoin(schema.user, eq(schema.user.id, schema.report.ownerUserId))
		.where(isNull(schema.report.deletedAt))
		.orderBy(schema.report.name);
	const summary = ({ r, ownerName }: (typeof rows)[number]): CustomReportSummary => ({
		id: r.id,
		name: r.name,
		description: r.description,
		subject: r.subject as Subject,
		ownerName,
		ownerUserId: r.ownerUserId,
		sharedRoles: r.sharedRoles,
		updatedAt: r.updatedAt.toISOString()
	});
	const visible = rows.filter(({ r }) => subjectVisible(a.perms, r.subject as Subject));
	return {
		mine: visible.filter(({ r }) => isMine(a, r)).map(summary),
		shared: visible.filter(({ r }) => !isMine(a, r) && sharedWithMe(a, r)).map(summary)
	};
}

/** A saved report's definition, for its page and the builder (theirs, or shared with them). */
export async function getCustomReport(actor: Actor | null, id: string) {
	const a = requireAny(actor, ...BUILDER_ANY);
	const r = await loadReport(a, id);
	if (!subjectVisible(a.perms, r.subject as Subject)) error(403, `Your role can't see ${SUBJECT_LABEL[r.subject as Subject].toLowerCase()}.`);
	return { id: r.id, ...toDef(r), sharedRoles: r.sharedRoles, mine: isMine(a, r), updatedAt: r.updatedAt.toISOString() };
}

function checkSubject(a: Actor, def: Def) {
	if (!subjectVisible(a.perms, def.subject)) error(403, `Your role can't see ${SUBJECT_LABEL[def.subject].toLowerCase()}.`);
}

/** Role keys that exist, for sharing. Unknown keys are refused. */
async function checkRoles(keys: string[]) {
	if (!keys.length) return;
	const rows = await db.select({ key: schema.role.key }).from(schema.role);
	const known = new Set(rows.map((r) => r.key));
	const bad = keys.filter((k) => !known.has(k));
	if (bad.length) error(400, `No role "${bad[0]}".`);
}

/** The roles a report can be shared with (all of them, by name). */
export async function shareableRoles(actor: Actor | null) {
	requireAny(actor, ...BUILDER_ANY);
	return db.select({ key: schema.role.key, name: schema.role.name }).from(schema.role).orderBy(schema.role.name);
}

const stored = (def: Def) => ({
	name: def.name,
	description: def.description ?? null,
	subject: def.subject,
	filters: def.filters,
	columns: def.columns,
	groupBy: def.groupBy ?? null,
	sort: def.sort ?? null,
	sharedRoles: [...new Set(def.sharedRoles ?? [])]
});

export async function createCustomReport(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, ...BUILDER_ANY);
	const def = reportDefinitionSchema.parse(input);
	checkSubject(a, def);
	await checkRoles(def.sharedRoles ?? []);
	return db.transaction(async (tx) => {
		const [row] = await tx.insert(schema.report).values({ ...stored(def), ownerUserId: a.userId }).returning();
		await audit(tx, a, { action: 'create', entity: 'report', entityId: row.id, after: row });
		return row;
	});
}

/** Changes a report. Only its owner can. */
export async function updateCustomReport(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, ...BUILDER_ANY);
	const before = await loadReport(a, id, { own: true });
	const def = reportDefinitionSchema.parse(input);
	checkSubject(a, def);
	await checkRoles(def.sharedRoles ?? []);
	return db.transaction(async (tx) => {
		const [after] = await tx.update(schema.report).set({ ...stored(def), updatedAt: sql`now()` }).where(eq(schema.report.id, id)).returning();
		await audit(tx, a, { action: 'update', entity: 'report', entityId: id, before, after });
		return after;
	});
}

/** Deletes a report (soft). Only its owner can. */
export async function deleteCustomReport(actor: Actor | null, id: string) {
	const a = requireAny(actor, ...BUILDER_ANY);
	const before = await loadReport(a, id, { own: true });
	await db.transaction(async (tx) => {
		await tx.update(schema.report).set({ deletedAt: sql`now()` }).where(eq(schema.report.id, id));
		await audit(tx, a, { action: 'delete', entity: 'report', entityId: id, before });
	});
	return { ok: true };
}

/**
 * The builder's live preview: the first 50 rows, the totals over those rows, and the full row count.
 * Not audited (nothing leaves the screen, and it runs on every change); giving columns are dropped as
 * for any run.
 */
export async function previewCustomReport(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, ...BUILDER_ANY);
	const def = reportDefinitionSchema.parse({ name: 'Preview', ...(input as object) });
	const { result, total } = await build(a, 'preview', def, { limit: PREVIEW_ROWS });
	return { ...result, totalRows: total };
}

/**
 * Runs a saved report for whoever opens it: theirs or shared with one of their roles (404 otherwise),
 * a subject they can see (403 otherwise), columns they can see. `range` replaces the report's own
 * date range for this run. Audited by output (giving runs, every export).
 */
export async function runCustomReport(actor: Actor | null, id: string, opts: { range?: DateRange | null; output: ReportOutput }): Promise<ReportResult> {
	const a = requireAny(actor, ...BUILDER_ANY);
	const r = await loadReport(a, id);
	const { result } = await build(a, r.id, toDef(r), { range: opts.range ?? null });
	await auditReport(a, result, opts.output);
	return result;
}

// ---------------------------------------------------------------------------
// Mailing labels (People and Households reports)
// ---------------------------------------------------------------------------

/**
 * Avery 5160 labels for the people or households a report lists. One per household by default ("The
 * Demoford Family" when more than one person on the report lives there), or one per person. People with
 * no address on file are left out and counted.
 */
export async function customReportLabels(actor: Actor | null, id: string, opts: { per?: 'household' | 'person'; range?: DateRange | null } = {}) {
	const a = requireAny(actor, ...BUILDER_ANY);
	const r = await loadReport(a, id);
	const def = toDef(r);
	if (def.subject !== 'people' && def.subject !== 'households') error(400, 'Mailing labels are for People and Households reports.');
	const { result, ids } = await build(a, r.id, def, { range: opts.range ?? null });
	const per = def.subject === 'households' ? 'household' : (opts.per ?? 'household');
	const personIds = [...new Set(ids.map((x) => x.person).filter((x): x is string => !!x))];
	const householdIds = [...new Set(ids.map((x) => x.household).filter((x): x is string => !!x))];
	const labels: MailingLabel[] = [];
	let skipped = 0;
	const lines = (a1: string | null, a2: string | null, city: string | null, state: string | null, zip: string | null) =>
		a1 ? [a1, ...(a2 ? [a2] : []), [city, [state, zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')] : null;

	if (def.subject === 'households' || per === 'household') {
		// People on the report, by household; anyone without a household gets their own label.
		const counts = new Map<string, number>();
		for (const x of ids) if (x.household) counts.set(x.household, (counts.get(x.household) ?? 0) + 1);
		if (householdIds.length) {
			const hs = await db.execute<{ id: string; name: string; address1: string | null; address2: string | null; city: string | null; state: string | null; postal_code: string | null; head: string | null; only: string | null }>(sql`
				select h.id, h.name, h.address1, h.address2, h.city, h.state, h.postal_code,
					(select hp.last_name from person hp where hp.household_id = h.id and hp.deleted_at is null and hp.household_role = 'head' order by hp.created_at limit 1) as head,
					(select ${personName('m')} from person m where m.household_id = h.id and m.deleted_at is null and m.deceased_date is null order by m.household_role = 'head' desc limit 1) as only
				from household h where h.id in (${sql.join(householdIds.map((i) => sql`${i}::uuid`), sql`, `)}) and h.deleted_at is null
				order by h.name`);
			for (const h of hs.rows) {
				const l = lines(h.address1, h.address2, h.city, h.state, h.postal_code);
				if (!l) {
					skipped++;
					continue;
				}
				const several = def.subject === 'households' || (counts.get(h.id) ?? 0) > 1;
				labels.push({ name: several ? familyName(h.name, h.head) : (h.only ?? familyName(h.name, h.head)), lines: l });
			}
		}
		const loners = ids.filter((x) => x.person && !x.household).map((x) => x.person!);
		if (loners.length) labels.push(...(await personLabels(loners, () => skipped++)));
	} else {
		labels.push(...(await personLabels(personIds, () => skipped++)));
	}
	await auditReport(a, result, 'labels');
	return { labels, skipped, title: result.title };
}

/**
 * The people a People or Households report lists, for Letters (Send a letter): everyone on a People
 * report, and every living member of each household on a Households report.
 */
export async function customReportPeople(actor: Actor | null, id: string): Promise<{ personIds: string[]; title: string }> {
	const a = requireAny(actor, ...BUILDER_ANY);
	const r = await loadReport(a, id);
	const def = toDef(r);
	if (def.subject !== 'people' && def.subject !== 'households') error(400, 'Letters go to the people on a People or Households report.');
	const { result, ids } = await build(a, r.id, def, {});
	let personIds = [...new Set(ids.map((x) => x.person).filter((x): x is string => !!x))];
	if (def.subject === 'households') {
		const hs = [...new Set(ids.map((x) => x.household).filter((x): x is string => !!x))];
		if (hs.length) {
			const rows = await db.execute<{ id: string }>(sql`select id from person where deleted_at is null and deceased_date is null and household_id in (${sql.join(hs.map((h) => sql`${h}::uuid`), sql`, `)})`);
			personIds = [...new Set([...personIds, ...rows.rows.map((x) => x.id)])];
		}
	}
	return { personIds, title: result.title };
}

async function personLabels(ids: string[], skip: () => void): Promise<MailingLabel[]> {
	if (!ids.length) return [];
	const rows = await db.execute<{ name: string; a1: string | null; a2: string | null; city: string | null; state: string | null; zip: string | null }>(sql`
		select ${personName()} as name, ${addr('address1')} as a1, ${addr('address2')} as a2, ${addr('city')} as city, ${addr('state')} as state, ${addr('postal_code')} as zip
		from person p left join household h on h.id = p.household_id and h.deleted_at is null
		where p.id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}) and p.deleted_at is null
		order by p.last_name, p.first_name`);
	const out: MailingLabel[] = [];
	for (const r of rows.rows) {
		if (!r.a1) {
			skip();
			continue;
		}
		out.push({ name: r.name, lines: [r.a1, ...(r.a2 ? [r.a2] : []), [r.city, [r.state, r.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')] });
	}
	return out;
}

/** The labels as a PDF on Avery 5160 sheets. */
export async function labelsPdf(labels: MailingLabel[]): Promise<Buffer> {
	return renderTypst('labels.typ', { layout: AVERY_5160, sheets: labelSheets(labels) });
}

// ---------------------------------------------------------------------------
// The builder's choices
// ---------------------------------------------------------------------------

/** Everything the builder offers this person: subjects they can see, custom fields, groups, funds, services, roles. */
export async function builderOptions(actor: Actor | null) {
	const a = requireAny(actor, ...BUILDER_ANY);
	const subjects = SUBJECTS.filter((s) => subjectVisible(a.perms, s));
	const people = can(a, 'people.view');
	const [custom, groups, funds, services, roles] = await Promise.all([
		people ? customFieldDefs() : Promise.resolve([]),
		people ? db.execute<{ id: string; name: string; kind: string }>(sql`select id, name, kind from "group" where deleted_at is null and active order by kind = 'class' desc, name`).then((r) => r.rows) : Promise.resolve([]),
		can(a, 'giving.view') ? db.select({ id: schema.fund.id, name: schema.fund.name }).from(schema.fund).where(isNull(schema.fund.deletedAt)).orderBy(schema.fund.sortOrder, schema.fund.name) : Promise.resolve([]),
		can(a, 'attendance.view') ? db.select({ id: schema.service.id, name: schema.service.name }).from(schema.service).orderBy(schema.service.sortOrder) : Promise.resolve([]),
		shareableRoles(a)
	]);
	return {
		subjects,
		custom: custom.map((c) => ({ key: `${CUSTOM_PREFIX}${c.key}`, label: c.label, type: c.type })),
		groups,
		funds,
		services,
		roles,
		perms: [...a.perms]
	};
}

export type { ReportDefinition, ReportFilters };
