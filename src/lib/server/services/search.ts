/**
 * Global search: people and households for the search panel (and the pickers, through
 * searchPeopleBrief and the people list's q filter, so all of them match the same way).
 *
 * Matching ignores case and accents (unaccent, wrapped as the immutable f_unaccent in migration 0024,
 * with trigram indexes). People: first, last and preferred name, "first last" and "last, first",
 * email, and any phone compared by digits only. Households: name, street, city, home phone digits.
 * A number such as "231" or "#231" also finds the giving unit's envelope, for giving.view only, and
 * never shows an amount. Soft-deleted rows never appear. Needs people.view.
 */
import { sql, type SQL } from 'drizzle-orm';
import { db } from '../db';
import { can, requireAny, type Actor } from '../actor';
import { statusSql } from './common';
import { parseQuery, type ParsedQuery } from '#lib/searchQuery';

export { fold, parseQuery, type ParsedQuery } from '#lib/searchQuery';

const esc = (s: string) => s.replace(/[\\%_]/g, (c) => '\\' + c);
const f = (col: SQL) => sql`f_unaccent(lower(coalesce(${col}, '')))`;

/**
 * SQL that matches person alias `p` (and household alias `h`, when joined) against a query. Also used by
 * the people list and the pickers.
 */
export function personMatchSql(q: ParsedQuery, opts: { household?: boolean } = {}): SQL {
	const like = `%${esc(q.text)}%`;
	const parts: SQL[] = [
		sql`${f(sql`p.first_name`)} like ${like}`,
		sql`${f(sql`p.last_name`)} like ${like}`,
		sql`${f(sql`p.preferred_name`)} like ${like}`,
		sql`${f(sql`p.first_name || ' ' || p.last_name`)} like ${like}`,
		sql`${f(sql`coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name`)} like ${like}`,
		sql`lower(coalesce(p.email, '')) like ${like}`
	];
	if (q.first && q.last) {
		const fp = `${esc(q.first)}%`;
		const lp = `${esc(q.last)}%`;
		parts.push(sql`((${f(sql`p.first_name`)} like ${fp} or ${f(sql`p.preferred_name`)} like ${fp}) and ${f(sql`p.last_name`)} like ${lp})`);
	}
	if (q.digits) {
		const d = `%${q.digits}%`;
		parts.push(sql`regexp_replace(coalesce(p.mobile_phone, ''), '[^0-9]', '', 'g') like ${d}`);
		if (opts.household) parts.push(sql`regexp_replace(coalesce(h.home_phone, ''), '[^0-9]', '', 'g') like ${d}`);
	}
	if (opts.household) parts.push(sql`${f(sql`h.name`)} like ${like}`);
	return sql`(${sql.join(parts, sql` or `)})`;
}

/** SQL that matches household alias `h`: name, street, city, home phone digits. Also used by the Households list. */
export function householdMatchSql(q: ParsedQuery): SQL {
	const like = `%${esc(q.text)}%`;
	return sql`(${f(sql`h.name`)} like ${like} or ${f(sql`h.address1`)} like ${like} or ${f(sql`h.city`)} like ${like}
		${q.digits ? sql`or regexp_replace(coalesce(h.home_phone, ''), '[^0-9]', '', 'g') like ${'%' + q.digits + '%'}` : sql``})`;
}

/** 0 exact name, 1 name starts with, 2 name contains, 3 anything else (phone, email, household). */
export function personRankSql(q: ParsedQuery): SQL {
	const full = f(sql`p.first_name || ' ' || p.last_name`);
	const pref = f(sql`coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name`);
	const like = `%${esc(q.text)}%`;
	const starts = `${esc(q.text)}%`;
	const lf = q.first && q.last ? sql` or (${f(sql`p.last_name`)} = ${q.last} and (${f(sql`p.first_name`)} = ${q.first} or ${f(sql`p.preferred_name`)} = ${q.first}))` : sql``;
	return sql`(case
		when ${full} = ${q.text} or ${pref} = ${q.text}${lf} then 0
		when ${full} like ${starts} or ${pref} like ${starts} or ${f(sql`p.last_name`)} like ${starts} or ${f(sql`p.first_name`)} like ${starts} or ${f(sql`p.preferred_name`)} like ${starts} then 1
		when ${full} like ${like} or ${pref} like ${like} then 2
		else 3 end)`;
}

export interface PersonHit {
	id: string;
	name: string;
	/** "Robert (Bob) Smith" when a preferred name differs. */
	fullName: string;
	status: string;
	householdName: string | null;
	phone: string | null;
	photoKey: string | null;
	/** What matched beyond the name: phone, email, household or envelope. */
	matched: 'name' | 'phone' | 'email' | 'household' | 'envelope';
	/** Their Sunday school class, for users who see classes (classes themselves are not searched). */
	className: string | null;
}

export interface HouseholdHit {
	id: string;
	name: string;
	firstNames: string[];
	street: string | null;
	city: string | null;
	matched: 'name' | 'address' | 'phone' | 'envelope';
}

export interface SearchResult {
	people: PersonHit[];
	households: HouseholdHit[];
	totals: { people: number; households: number };
}

const ACTIVE_FIRST = sql`case when status in ('former_member', 'deceased') then 1 else 0 end`;

export async function search(actor: Actor | null, raw: string, limit = 8): Promise<SearchResult> {
	const a = requireAny(actor, 'people.view');
	const q = parseQuery(raw);
	if (q.text.length < 2 && !q.envelope) return { people: [], households: [], totals: { people: 0, households: 0 } };
	const lim = Math.max(1, Math.min(limit, 50));
	const envelopes = q.envelope && can(a, 'giving.view') ? q.envelope : null;
	const envUnits = envelopes
		? sql`(select gu.person_id, gu.household_id from giving_unit gu join envelope_assignment ea on ea.giving_unit_id = gu.id
			where ea.envelope_number = ${envelopes} and ea.end_date is null and gu.deleted_at is null)`
		: null;

	const personWhere = sql`p.deleted_at is null and not p.account_placeholder and (${personMatchSql(q, { household: true })}${envUnits ? sql` or p.id in (select person_id from ${envUnits} e where person_id is not null)` : sql``})`;
	const people = await db.execute<{ id: string; first_name: string; last_name: string; preferred_name: string | null; status: string; household_name: string | null; mobile_phone: string | null; home_phone: string | null; email: string | null; photo_key: string | null; rank: number; env: boolean }>(sql`
		select * from (
			select p.id, p.first_name, p.last_name, p.preferred_name, ${statusSql()} as status, h.name as household_name,
				p.mobile_phone, h.home_phone, p.email, p.photo_key, ${personRankSql(q)} as rank,
				${envUnits ? sql`p.id in (select person_id from ${envUnits} e2 where person_id is not null)` : sql`false`} as env
			from person p left join household h on h.id = p.household_id and h.deleted_at is null
			where ${personWhere}
		) x
		order by rank, ${ACTIVE_FIRST}, last_name, coalesce(preferred_name, first_name)
		limit ${lim}`);
	const [{ n: peopleTotal }] = (await db.execute<{ n: number }>(sql`
		select count(*)::int as n from person p left join household h on h.id = p.household_id and h.deleted_at is null where ${personWhere}`)).rows;

	const like = `%${esc(q.text)}%`;
	const starts = `${esc(q.text)}%`;
	const hhMatch = sql`(${householdMatchSql(q)}${envUnits ? sql` or h.id in (select household_id from ${envUnits} e where household_id is not null)` : sql``})`;
	const households = await db.execute<{ id: string; name: string; address1: string | null; city: string | null; home_phone: string | null; first_names: string[] | null; rank: number; by_name: boolean; by_address: boolean; env: boolean }>(sql`
		select h.id, h.name, h.address1, h.city, h.home_phone,
			(select array_agg(coalesce(p.preferred_name, p.first_name) order by case p.household_role when 'head' then 0 when 'spouse' then 1 else 2 end, p.birth_date nulls last)
				from person p where p.household_id = h.id and p.deleted_at is null and p.deceased_date is null) as first_names,
			(case when ${f(sql`h.name`)} = ${q.text} or ${f(sql`regexp_replace(h.name, '\\s+household$', '', 'i')`)} = ${q.text} then 0
				when ${f(sql`h.name`)} like ${starts} then 1 when ${f(sql`h.name`)} like ${like} then 2 else 3 end) as rank,
			${f(sql`h.name`)} like ${like} as by_name,
			(${f(sql`h.address1`)} like ${like} or ${f(sql`h.city`)} like ${like}) as by_address,
			${envUnits ? sql`h.id in (select household_id from ${envUnits} e2 where household_id is not null)` : sql`false`} as env
		from household h
		where h.deleted_at is null and ${hhMatch}
		order by rank, h.name
		limit ${lim}`);
	const [{ n: hhTotal }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from household h where h.deleted_at is null and ${hhMatch}`)).rows;

	const digitsOf = (s: string | null) => (s ?? '').replace(/\D/g, '');
	const { classesFor } = await import('./sundaySchool');
	const classes = await classesFor(a, people.rows.map((r) => r.id));
	return {
		people: people.rows.map((r) => {
			const shown = r.preferred_name ?? r.first_name;
			const phoneHit = q.digits ? [r.mobile_phone, r.home_phone].find((ph) => digitsOf(ph).includes(q.digits)) : undefined;
			const nameHit = r.rank < 3;
			const matched: PersonHit['matched'] = nameHit ? 'name' : phoneHit ? 'phone' : r.env ? 'envelope' : (r.email ?? '').toLowerCase().includes(q.text) ? 'email' : 'household';
			return {
				id: r.id,
				name: `${shown} ${r.last_name}`,
				fullName: r.preferred_name && r.preferred_name !== r.first_name ? `${r.first_name} (${r.preferred_name}) ${r.last_name}` : `${r.first_name} ${r.last_name}`,
				status: r.status,
				householdName: r.household_name,
				phone: phoneHit ?? r.mobile_phone ?? r.home_phone ?? null,
				photoKey: r.photo_key,
				matched,
				className: classes.get(r.id) ?? null
			};
		}),
		households: households.rows.map((r) => ({
			id: r.id,
			name: r.name,
			firstNames: r.first_names ?? [],
			street: r.address1,
			city: r.city,
			matched: r.by_name ? 'name' : r.by_address ? 'address' : r.env ? 'envelope' : 'phone'
		})),
		totals: { people: peopleTotal, households: hhTotal }
	};
}
