/**
 * Record a gift: one gift outside any offering (a check in the mail, cash handed to the Treasurer
 * mid-week). It has no offering (batch_id stays null, like imported history and noncash gifts), so it
 * counts toward totals and statements as soon as it is saved. Corrections work like imported gifts:
 * the Treasurer voids it with a reason and records the right amount.
 */
import { error } from '@sveltejs/kit';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';
import { isoDate, optText } from './common';
import { envelopeOn } from './giving';
import { benefitSchema, entryMethod, giftLinesSchema } from './batches';
import { benefitStatus } from '#lib/givingRules';

export const giftSchema = z
	.object({
		givingUnitId: z.string({ message: 'Pick the giver.' }).uuid('Pick the giver.'),
		giftDate: isoDate,
		method: z.enum(['cash', 'check', 'other']).optional(),
		checkNumber: optText(30),
		notes: optText(1000),
		gifts: giftLinesSchema,
		benefit: benefitSchema
	})
	.refine((e) => !e.benefit || e.gifts.length === 1, { message: 'Enter a payment that bought something on its own, to one fund.', path: ['benefit'] })
	.refine((e) => !e.benefit || e.benefit.valueCents <= e.gifts[0].amountCents, { message: 'The value received cannot be more than the payment.', path: ['benefit'] });

export async function recordGift(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'giving.entry');
	const data = giftSchema.parse(input);
	const method = entryMethod(data);
	return db.transaction(async (tx) => {
		const [unit] = await tx.select().from(schema.givingUnit).where(and(eq(schema.givingUnit.id, data.givingUnitId), isNull(schema.givingUnit.deletedAt)));
		if (!unit) error(404, 'Giving unit not found.');
		const funds = await tx.select({ id: schema.fund.id }).from(schema.fund).where(and(inArray(schema.fund.id, data.gifts.map((g) => g.fundId)), isNull(schema.fund.deletedAt), eq(schema.fund.active, true)));
		if (funds.length !== new Set(data.gifts.map((g) => g.fundId)).size) error(400, 'One of the funds is not in use.');
		const envelopeNumber = await envelopeOn(tx, unit.id, data.giftDate);
		const entryId = randomUUID();
		const rows = await tx
			.insert(schema.contribution)
			.values(
				data.gifts.map((g) => ({
					givingUnitId: unit.id,
					fundId: g.fundId,
					giftDate: data.giftDate,
					amountCents: g.amountCents,
					method,
					checkNumber: method === 'check' ? data.checkNumber : null,
					source: 'direct',
					envelopeNumber,
					notes: data.notes ?? null,
					entryId,
					benefitDescription: data.benefit?.description ?? null,
					benefitValueCents: data.benefit?.valueCents ?? null,
					benefitToken: data.benefit?.token ?? false
				}))
			)
			.returning();
		await audit(tx, a, {
			action: 'create',
			entity: 'direct_gift',
			entityId: entryId,
			after: { givingUnitId: unit.id, giftDate: data.giftDate, method, checkNumber: method === 'check' ? data.checkNumber : null, notes: data.notes ?? null, gifts: rows.map((r) => ({ id: r.id, fundId: r.fundId, amountCents: r.amountCents })), benefit: data.benefit ?? null }
		});
		const status = data.benefit ? benefitStatus(rows[0].amountCents, data.benefit.valueCents, data.benefit.token, data.giftDate) : null;
		return { entryId, name: unit.name, envelopeNumber, contributionId: rows[0].id, gifts: rows.length, totalCents: rows.reduce((n, r) => n + r.amountCents, 0), method, disclosure: status?.disclosure ?? false };
	});
}

/** Givers for the Record a gift form: by envelope number (exact) or name. Name and envelope only. */
export async function findGivers(actor: Actor | null, q: string) {
	requireAny(actor, 'giving.entry', 'giving.view');
	const term = (q ?? '').trim();
	if (!term) return [];
	const rows = await db.execute<{ id: string; name: string; envelope: string | null }>(sql`
		select gu.id, gu.name,
			(select ea.envelope_number from envelope_assignment ea where ea.giving_unit_id = gu.id and ea.end_date is null limit 1) as envelope
		from giving_unit gu
		where gu.deleted_at is null and (gu.name ilike ${'%' + term + '%'} or exists (select 1 from envelope_assignment ea where ea.giving_unit_id = gu.id and ea.end_date is null and ea.envelope_number = ${term}))
		order by (exists (select 1 from envelope_assignment ea where ea.giving_unit_id = gu.id and ea.end_date is null and ea.envelope_number = ${term})) desc, gu.active desc, gu.name
		limit 12`);
	return rows.rows.map((r) => ({ id: r.id, name: r.name, envelopeNumber: r.envelope }));
}

export const rangeSchema = z.object({ from: isoDate, to: isoDate }).refine((r) => r.from <= r.to, { message: 'The start date must be on or before the end date.', path: ['to'] });

/**
 * Gifts outside offerings, for matching to bank deposits: every Record a gift entry in a date range,
 * with totals by cash, check and other. A report only; nothing is closed.
 */
export async function giftsOutsideOfferings(actor: Actor | null, input: { from?: string; to?: string }) {
	requireAny(actor, 'giving.view', 'giving.entry');
	const now = new Date();
	const first = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
	const { from, to } = rangeSchema.parse({ from: input.from || first, to: input.to || `${now.getFullYear()}-12-31` });
	const rows = await db.execute<{ entry_id: string; id: string; gift_date: string; giving_unit_id: string; name: string; envelope_number: string | null; method: string; check_number: string | null; fund: string; amount_cents: string; notes: string | null; benefit_description: string | null; created_at: string }>(sql`
		select c.entry_id, c.id, c.gift_date, c.giving_unit_id, gu.name, c.envelope_number, c.method, c.check_number, f.name as fund, c.amount_cents, c.notes, c.benefit_description, c.created_at
		from contribution c join giving_unit gu on gu.id = c.giving_unit_id join fund f on f.id = c.fund_id
		where c.source = 'direct' and c.deleted_at is null and c.batch_id is null and c.gift_date between ${from} and ${to}
		order by c.gift_date, c.created_at, f.sort_order`);
	type Entry = { entryId: string; contributionId: string; giftDate: string; givingUnitId: string; name: string; envelopeNumber: string | null; method: string; checkNumber: string | null; notes: string | null; benefit: string | null; gifts: { fund: string; amountCents: number }[]; totalCents: number };
	const entries: Entry[] = [];
	const byId = new Map<string, Entry>();
	for (const r of rows.rows) {
		const key = r.entry_id ?? r.id;
		let e = byId.get(key);
		if (!e) {
			e = { entryId: key, contributionId: r.id, giftDate: r.gift_date, givingUnitId: r.giving_unit_id, name: r.name, envelopeNumber: r.envelope_number, method: r.method, checkNumber: r.check_number, notes: r.notes, benefit: r.benefit_description, gifts: [], totalCents: 0 };
			byId.set(key, e);
			entries.push(e);
		}
		e.gifts.push({ fund: r.fund, amountCents: Number(r.amount_cents) });
		e.totalCents += Number(r.amount_cents);
	}
	const sum = (m: string) => entries.filter((e) => e.method === m).reduce((n, e) => n + e.totalCents, 0);
	return { from, to, entries, totals: { cashCents: sum('cash'), checkCents: sum('check'), otherCents: sum('other'), totalCents: entries.reduce((n, e) => n + e.totalCents, 0), checks: entries.filter((e) => e.method === 'check').length } };
}
