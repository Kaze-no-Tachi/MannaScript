import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';

/** Membership status shown in lists. Derived from membership events plus the stored non-member status. */
export type PersonStatus =
	| 'member'
	| 'non_resident_member'
	| 'former_member'
	| 'deceased'
	| 'attender'
	| 'visitor'
	| 'prospect';

export const STATUS_LABEL: Record<PersonStatus, string> = {
	member: 'Member',
	non_resident_member: 'Non-resident member',
	former_member: 'Former member',
	deceased: 'Deceased',
	attender: 'Attender',
	visitor: 'Visitor',
	prospect: 'Prospect'
};

/**
 * SQL for a person's latest roll event on or before a date (letters requested are not roll events).
 * `p` must be the person table alias in the surrounding query.
 */
export function lastRollEvent(asOf: SQL = sql`current_date`) {
	return sql`(select e.type from membership_event e
		where e.person_id = p.id and e.deleted_at is null and e.type <> 'letter_requested' and e.event_date <= ${asOf}
		order by e.event_date desc, e.created_at desc limit 1)`;
}

/** SQL expression for the derived status of person alias `p`. */
export function statusSql(asOf: SQL = sql`current_date`) {
	const last = lastRollEvent(asOf);
	return sql`(case
		when p.deceased_date is not null or ${last} = 'dismissed_death' then 'deceased'
		when ${last} like 'received_%' then (case when p.non_resident then 'non_resident_member' else 'member' end)
		when ${last} like 'dismissed_%' then 'former_member'
		else p.non_member_status end)`;
}

/** Status groups used by the filter pills on the members list. */
export const STATUS_GROUPS = {
	all: null,
	members: ['member'],
	non_resident: ['non_resident_member'],
	roll: ['member', 'non_resident_member'],
	attenders: ['attender'],
	visitors: ['visitor', 'prospect'],
	former: ['former_member', 'deceased'],
	/** The Visitors page: everyone not on the roll who is still around. */
	nonmembers: ['attender', 'visitor', 'prospect'],
	prospects: ['prospect']
} as const satisfies Record<string, readonly PersonStatus[] | null>;
export type StatusGroup = keyof typeof STATUS_GROUPS;

export const emptyToNull = (v: unknown) => (v === '' || v === undefined ? null : v);
export const optText = (max = 500) =>
	z.preprocess((v) => (typeof v === 'string' ? emptyToNull(v.trim()) : emptyToNull(v)), z.string().max(max).nullable().optional());
export const reqText = (max = 200) => z.string().trim().min(1, 'Required').max(max);
export const isoDate = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
	.refine((s) => !Number.isNaN(Date.parse(s + 'T00:00:00Z')), 'Not a real date');
export const optDate = z.preprocess(emptyToNull, isoDate.nullable().optional());

export function today() {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Only the keys present in `patch`, for partial updates. */
export function defined<T extends Record<string, unknown>>(patch: T): Partial<T> {
	return Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/**
 * Baptism status for person alias `p`, the one rule behind the members list chip, the
 * "needs baptism here" list and its filter:
 * - yes: baptized at this church
 * - yes_elsewhere: baptized at another church, accepted (a church of like faith)
 * - needs: baptized elsewhere and not accepted, or no baptism for a member or anyone saved
 * - unknown: a non-member with no salvation or baptism recorded
 */
export function baptismStatusSql() {
	const bap = (cond: SQL) => sql`exists (select 1 from spiritual_record s where s.person_id = p.id and s.deleted_at is null and s.type = 'baptism' and ${cond})`;
	return sql`(case
		when ${bap(sql`not s.elsewhere`)} then 'yes'
		when ${bap(sql`s.elsewhere and coalesce(s.accepted, false)`)} then 'yes_elsewhere'
		when ${bap(sql`s.elsewhere`)} then 'needs'
		when ${statusSql()} in ('member', 'non_resident_member')
			or exists (select 1 from spiritual_record s where s.person_id = p.id and s.deleted_at is null and s.type = 'salvation') then 'needs'
		else 'unknown' end)`;
}
