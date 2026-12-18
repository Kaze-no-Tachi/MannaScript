/**
 * The Giving panel on member and household pages (giving.view only). It uses the same services as the
 * giving unit page (getUnit, unitFaithPromise), so the totals always agree.
 */
import { error } from '@sveltejs/kit';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db, schema, type Q } from '../db';
import { can, requireAny, type Actor } from '../actor';
import { COUNTED, getUnit } from './giving';
import { unitFaithPromise } from './faithPromise';
import { isMailConfigured } from '../mail';

/** The next free envelope number: one past the highest number in use, skipping numbers retired this year. */
export async function suggestEnvelope(q: Q = db) {
	const year = new Date().getFullYear();
	const [r] = (await q.execute<{ n: number | null }>(sql`
		select max(nullif(regexp_replace(envelope_number, '[^0-9]', '', 'g'), '')::int) as n from envelope_assignment
		where envelope_number ~ '^[0-9]+$' and (end_date is null or extract(year from end_date) >= ${year})`)).rows;
	let n = (r?.n ?? 0) + 1;
	for (let i = 0; i < 500; i++, n++) {
		const [taken] = (await q.execute<{ x: number }>(sql`select 1 as x from envelope_assignment where envelope_number = ${String(n)} and (end_date is null or extract(year from end_date) >= ${year}) limit 1`)).rows;
		if (!taken) return String(n);
	}
	return String(n);
}

async function householdUnitName(q: Q, householdId: string) {
	const rows = await q.execute<{ first_name: string; preferred_name: string | null; last_name: string; household_name: string }>(sql`
		select p.first_name, p.preferred_name, p.last_name, h.name as household_name from household h
		left join person p on p.household_id = h.id and p.deleted_at is null and p.deceased_date is null and p.household_role in ('head', 'spouse')
		where h.id = ${householdId}
		order by case p.household_role when 'head' then 0 else 1 end`);
	const people = rows.rows.filter((r) => r.first_name);
	if (!people.length) return (rows.rows[0]?.household_name ?? 'Household').replace(/ household$/i, '');
	const first = people.map((p) => p.preferred_name ?? p.first_name);
	const lasts = [...new Set(people.map((p) => p.last_name))];
	return lasts.length === 1 ? `${first.join(' and ')} ${lasts[0]}` : people.map((p) => `${p.preferred_name ?? p.first_name} ${p.last_name}`).join(' and ');
}

async function summary(actor: Actor, unitId: string) {
	const year = new Date().getFullYear();
	const u = await getUnit(actor, unitId, year);
	const recent = await db.execute<{ id: string; gift_date: string; fund: string; amount_cents: string; method: string; check_number: string | null; source: string; batch_ref: string | null; noncash_description: string | null }>(sql`
		select c.id, c.gift_date, f.name as fund, c.amount_cents, c.method, c.check_number, c.source, c.batch_ref, c.noncash_description
		from contribution c join fund f on f.id = c.fund_id
		where c.giving_unit_id = ${unitId} and ${COUNTED}
		order by c.gift_date desc, c.created_at desc limit 5`);
	return {
		year,
		unit: { id: u.unit.id, name: u.unit.name, kind: u.unit.kind, active: u.unit.active },
		envelopeNumber: u.currentEnvelope,
		fundTotals: u.fundTotals,
		totalCents: u.totalCents,
		pendingCents: u.pending.reduce((n, g) => n + g.amountCents, 0),
		pendingGifts: u.pending.length,
		lastGiftDate: recent.rows[0]?.gift_date ?? null,
		recent: recent.rows.map((r) => ({ id: r.id, giftDate: r.gift_date, fund: r.fund, amountCents: Number(r.amount_cents), method: r.method, checkNumber: r.check_number, offering: r.source === 'direct' ? 'Direct' : r.batch_ref, noncashDescription: r.noncash_description })),
		faithPromise: await unitFaithPromise(actor, unitId, year)
	};
}

function abilities(a: Actor) {
	return { edit: can(a, 'giving.edit'), entry: can(a, 'giving.entry') };
}

/** The panel for a member: their own (individual) giving unit, or else their household's. */
export async function givingForPerson(actor: Actor | null, personId: string) {
	const a = requireAny(actor, 'giving.view');
	const [p] = await db.select().from(schema.person).where(and(eq(schema.person.id, personId), isNull(schema.person.deletedAt)));
	if (!p) error(404, 'Person not found.');
	const [own] = await db.select({ id: schema.givingUnit.id }).from(schema.givingUnit).where(and(eq(schema.givingUnit.personId, personId), eq(schema.givingUnit.kind, 'individual'), isNull(schema.givingUnit.deletedAt)));
	const [house] = p.householdId ? await db.select({ id: schema.givingUnit.id }).from(schema.givingUnit).where(and(eq(schema.givingUnit.householdId, p.householdId), eq(schema.givingUnit.kind, 'household'), isNull(schema.givingUnit.deletedAt))) : [];
	const unitId = own?.id ?? house?.id ?? null;
	const base = { can: abilities(a), mailConfigured: await isMailConfigured(), via: own ? ('individual' as const) : house ? ('household' as const) : null };
	if (unitId) return { ...base, giving: await summary(a, unitId), setup: null };
	const name = `${p.preferredName ?? p.firstName} ${p.lastName}`;
	return {
		...base,
		giving: null,
		setup: {
			suggestedEnvelope: await suggestEnvelope(),
			household: p.householdId ? { id: p.householdId, name: await householdUnitName(db, p.householdId) } : null,
			individual: { personId: p.id, name }
		}
	};
}

/** The panel for a household: its household giving unit. */
export async function givingForHousehold(actor: Actor | null, householdId: string) {
	const a = requireAny(actor, 'giving.view');
	const [h] = await db.select().from(schema.household).where(and(eq(schema.household.id, householdId), isNull(schema.household.deletedAt)));
	if (!h) error(404, 'Household not found.');
	const [unit] = await db.select({ id: schema.givingUnit.id }).from(schema.givingUnit).where(and(eq(schema.givingUnit.householdId, householdId), eq(schema.givingUnit.kind, 'household'), isNull(schema.givingUnit.deletedAt)));
	const base = { can: abilities(a), mailConfigured: await isMailConfigured(), via: unit ? ('household' as const) : null };
	if (unit) return { ...base, giving: await summary(a, unit.id), setup: null };
	return { ...base, giving: null, setup: { suggestedEnvelope: await suggestEnvelope(), household: { id: h.id, name: await householdUnitName(db, h.id) }, individual: null } };
}
