/**
 * Faith promise: each giving unit's annual missions commitment, and progress against it. Progress counts
 * only counted gifts to the faith promise fund (Giving → Funds) dated in the commitment year.
 * Commitments are giving data: giving.view to see them, giving.edit to set them.
 */
import { error } from '@sveltejs/kit';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';
import { optText } from './common';
import { COUNTED } from './giving';

export async function faithPromiseFund(q: Q = db) {
	const [f] = await q.select({ id: schema.fund.id, name: schema.fund.name }).from(schema.fund).where(and(eq(schema.fund.faithPromise, true), isNull(schema.fund.deletedAt)));
	return f ?? null;
}

async function givenTo(q: Q, unitId: string, fundId: string, year: number) {
	const [r] = (await q.execute<{ cents: string | null }>(sql`
		select sum(c.amount_cents) as cents from contribution c
		where c.giving_unit_id = ${unitId} and c.fund_id = ${fundId} and ${COUNTED} and extract(year from c.gift_date) = ${year}`)).rows;
	return Number(r?.cents ?? 0);
}

/** A unit's commitment and progress for a year (null when there is no faith promise fund). */
export async function unitFaithPromise(actor: Actor | null, unitId: string, year: number) {
	requireAny(actor, 'giving.view');
	const fund = await faithPromiseFund();
	if (!fund) return null;
	const [p] = await db.select().from(schema.faithPromise).where(and(eq(schema.faithPromise.givingUnitId, unitId), eq(schema.faithPromise.year, year)));
	const given = await givenTo(db, unitId, fund.id, year);
	return { fundId: fund.id, fundName: fund.name, year, promisedCents: p?.amountCents ?? 0, notes: p?.notes ?? null, givenCents: given, percent: p ? Math.round((given / p.amountCents) * 100) : null };
}

export const promiseSchema = z.object({
	year: z.number().int().min(2000).max(2100),
	amountCents: z.number({ message: 'Enter the amount promised.' }).int().min(0, 'Enter the amount promised.').max(100_000_000),
	notes: optText(500)
});

/** Sets (or, with 0, removes) a unit's faith promise for a year. */
export async function setFaithPromise(actor: Actor | null, unitId: string, input: unknown) {
	const a = requireAny(actor, 'giving.edit');
	const data = promiseSchema.parse(input);
	if (!z.string().uuid().safeParse(unitId).success) error(404, 'Giving unit not found.');
	return db.transaction(async (tx) => {
		const [u] = await tx.select().from(schema.givingUnit).where(and(eq(schema.givingUnit.id, unitId), isNull(schema.givingUnit.deletedAt)));
		if (!u) error(404, 'Giving unit not found.');
		if (!(await faithPromiseFund(tx))) error(409, 'Mark the missions fund as the faith promise fund first (Giving → Funds).');
		const [before] = await tx.select().from(schema.faithPromise).where(and(eq(schema.faithPromise.givingUnitId, unitId), eq(schema.faithPromise.year, data.year)));
		if (data.amountCents === 0) {
			if (!before) return { ok: true, removed: false };
			await tx.delete(schema.faithPromise).where(eq(schema.faithPromise.id, before.id));
			await audit(tx, a, { action: 'delete', entity: 'faith_promise', entityId: before.id, before, meta: { givingUnitId: unitId } });
			return { ok: true, removed: true };
		}
		if (before) {
			const [after] = await tx.update(schema.faithPromise).set({ amountCents: data.amountCents, notes: data.notes ?? null, updatedAt: new Date() }).where(eq(schema.faithPromise.id, before.id)).returning();
			await audit(tx, a, { action: 'update', entity: 'faith_promise', entityId: after.id, before, after, meta: { givingUnitId: unitId } });
			return after;
		}
		const [row] = await tx.insert(schema.faithPromise).values({ givingUnitId: unitId, year: data.year, amountCents: data.amountCents, notes: data.notes ?? null }).returning();
		await audit(tx, a, { action: 'create', entity: 'faith_promise', entityId: row.id, after: row, meta: { givingUnitId: unitId } });
		return row;
	});
}

/** Every commitment for a year with progress, plus what was given to the fund without a promise. */
export async function faithPromiseReport(actor: Actor | null, year: number) {
	requireAny(actor, 'giving.view');
	if (!Number.isInteger(year)) error(400, 'Pick a year.');
	const fund = await faithPromiseFund();
	if (!fund) return { year, fund: null, rows: [], promisedCents: 0, givenCents: 0, givenWithoutPromiseCents: 0, unitsWithoutPromise: 0 };
	const rows = await db.execute<{ id: string; name: string; envelope: string | null; promised: string | null; given: string | null; notes: string | null }>(sql`
		with given as (
			select c.giving_unit_id as id, sum(c.amount_cents) as cents from contribution c
			where c.fund_id = ${fund.id} and ${COUNTED} and c.giving_unit_id is not null and extract(year from c.gift_date) = ${year}
			group by c.giving_unit_id
		)
		select gu.id, gu.name, fp.amount_cents as promised, fp.notes, g.cents as given,
			(select ea.envelope_number from envelope_assignment ea where ea.giving_unit_id = gu.id and ea.start_date <= make_date(${year}, 12, 31)
				and (ea.end_date is null or ea.end_date >= make_date(${year}, 1, 1)) order by ea.start_date desc limit 1) as envelope
		from giving_unit gu
		left join faith_promise fp on fp.giving_unit_id = gu.id and fp.year = ${year}
		left join given g on g.id = gu.id
		where gu.deleted_at is null and (fp.id is not null or g.cents is not null)
		order by gu.name`);
	const list = rows.rows.map((r) => {
		const promised = Number(r.promised ?? 0);
		const given = Number(r.given ?? 0);
		return { givingUnitId: r.id, name: r.name, envelope: r.envelope, promisedCents: promised, givenCents: given, remainingCents: Math.max(0, promised - given), percent: promised ? Math.round((given / promised) * 100) : null, notes: r.notes };
	});
	const promised = list.filter((r) => r.promisedCents);
	const without = list.filter((r) => !r.promisedCents);
	return {
		year,
		fund,
		rows: promised,
		promisedCents: promised.reduce((n, r) => n + r.promisedCents, 0),
		givenCents: promised.reduce((n, r) => n + r.givenCents, 0),
		givenWithoutPromiseCents: without.reduce((n, r) => n + r.givenCents, 0),
		unitsWithoutPromise: without.length
	};
}
