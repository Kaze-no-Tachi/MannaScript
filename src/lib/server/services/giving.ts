/**
 * Giving records. Everything here needs a giving permission; nothing here is reachable from
 * people, directory, search or export code paths without one.
 */
import { error } from '@sveltejs/kit';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';
import { isoDate, optText } from './common';
import { benefitStatus, NONCASH_ESTIMATES, noncashNote } from '#lib/givingRules';

function dayBefore(d: string) {
	const t = new Date(d + 'T00:00:00Z');
	t.setUTCDate(t.getUTCDate() - 1);
	return t.toISOString().slice(0, 10);
}

/**
 * A gift counts toward totals, reports and statements once it is in a closed offering (batch), or when
 * it came from imported history (no batch). Gifts in an open offering are pending. Use with alias c.
 */
export const COUNTED = sql.raw(`(c.deleted_at is null and (c.batch_id is null or exists (select 1 from giving_batch gb where gb.id = c.batch_id and gb.status = 'closed')))`);

const envelope = z.string().trim().regex(/^[A-Za-z0-9-]{1,12}$/, 'Envelope numbers are letters, digits or dashes (up to 12).');

// ---------------------------------------------------------------------------
// Envelope numbers
// ---------------------------------------------------------------------------

/** The envelope number a unit used on a date. */
export async function envelopeOn(q: Q, unitId: string, date: string): Promise<string | null> {
	const r = await q.execute<{ n: string }>(sql`
		select envelope_number as n from envelope_assignment
		where giving_unit_id = ${unitId} and start_date <= ${date} and (end_date is null or end_date >= ${date})
		order by start_date desc limit 1`);
	return r.rows[0]?.n ?? null;
}

/** The giving unit holding an envelope number on a date. */
export async function unitForEnvelope(q: Q, number: string, date: string): Promise<string | null> {
	const r = await q.execute<{ id: string }>(sql`
		select ea.giving_unit_id as id from envelope_assignment ea join giving_unit gu on gu.id = ea.giving_unit_id and gu.deleted_at is null
		where ea.envelope_number = ${number} and ea.start_date <= ${date} and (ea.end_date is null or ea.end_date >= ${date})
		order by ea.start_date desc limit 1`);
	return r.rows[0]?.id ?? null;
}

export const assignSchema = z.object({ envelopeNumber: envelope, startDate: isoDate });

/** Gives a unit a new envelope number from a date. The old number is closed the day before, so history is kept. */
export async function assignEnvelopeTx(tx: Q, unitId: string, input: z.infer<typeof assignSchema>) {
	const { envelopeNumber, startDate } = assignSchema.parse(input);
	const conflict = await tx.execute<{ name: string; end_date: string | null; start_date: string }>(sql`
		select gu.name, ea.end_date, ea.start_date from envelope_assignment ea join giving_unit gu on gu.id = ea.giving_unit_id
		where ea.envelope_number = ${envelopeNumber} and ea.giving_unit_id <> ${unitId}
			and (ea.end_date is null or ea.end_date >= ${startDate} or extract(year from ea.end_date) = extract(year from ${startDate}::date))`);
	if (conflict.rows.length) {
		const c = conflict.rows[0];
		if (c.end_date === null || c.end_date >= startDate) error(409, `Envelope ${envelopeNumber} is in use by ${c.name}.`);
		error(409, `Envelope ${envelopeNumber} was retired from ${c.name} this year. A retired number is not reissued in the same calendar year.`);
	}
	const [current] = await tx
		.select()
		.from(schema.envelopeAssignment)
		.where(and(eq(schema.envelopeAssignment.givingUnitId, unitId), isNull(schema.envelopeAssignment.endDate)));
	if (current) {
		if (current.envelopeNumber === envelopeNumber) error(409, `This unit already uses envelope ${envelopeNumber}.`);
		if (current.startDate >= startDate) error(409, `The current number started on ${current.startDate}. Pick a later start date.`);
		await tx.update(schema.envelopeAssignment).set({ endDate: dayBefore(startDate) }).where(eq(schema.envelopeAssignment.id, current.id));
	}
	const [row] = await tx.insert(schema.envelopeAssignment).values({ givingUnitId: unitId, envelopeNumber, startDate }).returning();
	return { previous: current ?? null, assignment: row };
}

export async function assignEnvelope(actor: Actor | null, unitId: string, input: unknown) {
	const a = requireAny(actor, 'giving.edit');
	return db.transaction(async (tx) => {
		await loadUnit(tx, unitId);
		const r = await assignEnvelopeTx(tx, unitId, assignSchema.parse(input));
		await audit(tx, a, { action: 'create', entity: 'envelope_assignment', entityId: r.assignment.id, before: r.previous, after: r.assignment, meta: { givingUnitId: unitId } });
		return r.assignment;
	});
}

/** Counters type an envelope number and see the name, to catch typos. Nothing else is returned. */
export async function lookupEnvelope(actor: Actor | null, number: string, date?: string) {
	requireAny(actor, 'giving.batch', 'giving.entry', 'giving.view');
	const on = date ? isoDate.parse(date) : new Date().toISOString().slice(0, 10);
	const id = await unitForEnvelope(db, envelope.parse(number), on);
	if (!id) error(404, `No giving unit has envelope ${number}.`);
	const [u] = await db.select({ name: schema.givingUnit.name }).from(schema.givingUnit).where(eq(schema.givingUnit.id, id));
	return { envelopeNumber: number, name: u.name };
}

// ---------------------------------------------------------------------------
// Giving units
// ---------------------------------------------------------------------------

async function loadUnit(q: Q, id: string) {
	const [u] = await q.select().from(schema.givingUnit).where(and(eq(schema.givingUnit.id, id), isNull(schema.givingUnit.deletedAt)));
	if (!u) error(404, 'Giving unit not found.');
	return u;
}

/**
 * Where a unit's statement goes: the household's address (or an individual's own address, falling back
 * to their household's), and the first email on file (head, then spouse; or the individual's).
 */
export async function unitMailing(q: Q, unit: { kind: string; householdId: string | null; personId: string | null }) {
	const r = await q.execute<{ address1: string | null; address2: string | null; city: string | null; state: string | null; postal_code: string | null; email: string | null }>(
		unit.kind === 'household'
			? sql`select h.address1, h.address2, h.city, h.state, h.postal_code,
					(select p.email from person p where p.household_id = h.id and p.deleted_at is null and p.deceased_date is null and p.email is not null and p.email <> ''
						and p.household_role in ('head', 'spouse') order by case p.household_role when 'head' then 0 else 1 end limit 1) as email
				from household h where h.id = ${unit.householdId}`
			: sql`select coalesce(p.address1, h.address1) as address1, case when p.address1 is not null then p.address2 else h.address2 end as address2,
					coalesce(p.city, h.city) as city, coalesce(p.state, h.state) as state, coalesce(p.postal_code, h.postal_code) as postal_code, nullif(p.email, '') as email
				from person p left join household h on h.id = p.household_id where p.id = ${unit.personId}`
	);
	const a = r.rows[0];
	if (!a) return { lines: [] as string[], email: null as string | null };
	const cityLine = [a.city, [a.state, a.postal_code].filter(Boolean).join(' ')].filter(Boolean).join(', ');
	return { lines: [a.address1, a.address2, cityLine].filter((x): x is string => Boolean(x && x.trim())), email: a.email };
}

export async function listUnits(actor: Actor | null, opts: { q?: string; year?: number } = {}) {
	requireAny(actor, 'giving.view');
	const year = opts.year ?? new Date().getFullYear();
	const like = opts.q ? '%' + opts.q.trim() + '%' : null;
	const rows = await db.execute<{ id: string; name: string; kind: string; active: boolean; envelope_number: string | null; total: string | null; gifts: number }>(sql`
		select gu.id, gu.name, gu.kind, gu.active,
			(select ea.envelope_number from envelope_assignment ea where ea.giving_unit_id = gu.id and ea.end_date is null limit 1) as envelope_number,
			(select sum(c.amount_cents) from contribution c where c.giving_unit_id = gu.id and ${COUNTED} and extract(year from c.gift_date) = ${year}) as total,
			(select count(*)::int from contribution c where c.giving_unit_id = gu.id and ${COUNTED} and extract(year from c.gift_date) = ${year}) as gifts
		from giving_unit gu
		where gu.deleted_at is null ${like ? sql`and (gu.name ilike ${like} or exists (select 1 from envelope_assignment ea where ea.giving_unit_id = gu.id and ea.envelope_number = ${opts.q!.trim()}))` : sql``}
		order by nullif(regexp_replace(coalesce((select ea.envelope_number from envelope_assignment ea where ea.giving_unit_id = gu.id and ea.end_date is null limit 1), ''), '[^0-9]', '', 'g'), '')::int nulls last, gu.name`);
	return rows.rows.map((r) => ({ id: r.id, name: r.name, kind: r.kind, active: r.active, envelopeNumber: r.envelope_number, yearTotalCents: Number(r.total ?? 0), gifts: r.gifts, year }));
}

export async function getUnit(actor: Actor | null, id: string, year?: number) {
	requireAny(actor, 'giving.view');
	const unit = await loadUnit(db, id);
	const y = year ?? new Date().getFullYear();
	const assignments = await db.select().from(schema.envelopeAssignment).where(eq(schema.envelopeAssignment.givingUnitId, id)).orderBy(desc(schema.envelopeAssignment.startDate));
	const people = await db.execute<{ id: string; first_name: string; last_name: string; preferred_name: string | null }>(
		unit.kind === 'household'
			? sql`select id, first_name, last_name, preferred_name from person where household_id = ${unit.householdId} and deleted_at is null
				and household_role in ('head', 'spouse') order by case household_role when 'head' then 0 else 1 end`
			: sql`select id, first_name, last_name, preferred_name from person where id = ${unit.personId}`
	);
	const contributions = await db.execute<{ id: string; gift_date: string; fund_id: string; fund_name: string; amount_cents: string; method: string; check_number: string | null; batch_ref: string | null; source: string; envelope_number: string | null; noncash_description: string | null; noncash_estimate: string | null; benefit_description: string | null; benefit_value_cents: string | null; benefit_token: boolean; notes: string | null; deductible: boolean }>(sql`
		select c.id, c.gift_date, c.fund_id, f.name as fund_name, c.amount_cents, c.method, c.check_number, c.batch_ref, c.source, c.envelope_number, c.noncash_description, c.noncash_estimate, c.benefit_description, c.benefit_value_cents, c.benefit_token, c.notes, f.deductible
		from contribution c join fund f on f.id = c.fund_id
		where c.giving_unit_id = ${id} and ${COUNTED} and extract(year from c.gift_date) = ${y}
		order by c.gift_date desc, f.sort_order, f.name`);
	const pendingRows = await db.execute<{ id: string; gift_date: string; fund_name: string; amount_cents: string; method: string; check_number: string | null; batch_id: string; label: string }>(sql`
		select c.id, c.gift_date, f.name as fund_name, c.amount_cents, c.method, c.check_number, c.batch_id, gb.label
		from contribution c join fund f on f.id = c.fund_id join giving_batch gb on gb.id = c.batch_id
		where c.giving_unit_id = ${id} and c.deleted_at is null and gb.status = 'open'
		order by c.gift_date desc`);
	const list = contributions.rows.map((c) => ({
		id: c.id, giftDate: c.gift_date, fundId: c.fund_id, fundName: c.fund_name, amountCents: Number(c.amount_cents), method: c.method,
		checkNumber: c.check_number, batchRef: c.batch_ref, source: c.source, envelopeNumber: c.envelope_number, noncashDescription: c.noncash_description, deductible: c.deductible,
		noncashEstimate: c.noncash_estimate, noncashNote: c.method === 'noncash' ? noncashNote(c.noncash_estimate) : null, notes: c.notes,
		benefit: c.benefit_description ? { description: c.benefit_description, valueCents: Number(c.benefit_value_cents ?? 0), token: c.benefit_token, status: benefitStatus(Number(c.amount_cents), Number(c.benefit_value_cents ?? 0), c.benefit_token, c.gift_date) } : null
	}));
	const totals = new Map<string, { fundId: string; fundName: string; cents: number }>();
	for (const c of list) {
		const t = totals.get(c.fundId) ?? { fundId: c.fundId, fundName: c.fundName, cents: 0 };
		t.cents += c.amountCents;
		totals.set(c.fundId, t);
	}
	const years = await db.execute<{ y: number }>(sql`select distinct extract(year from c.gift_date)::int as y from contribution c where c.giving_unit_id = ${id} and ${COUNTED} order by 1 desc`);
	const imported = await db.execute<{ through: string | null; at: string | null; source: string | null }>(sql`
		select max(c.gift_date) as through, max(c.created_at)::date::text as at, min(c.source) as source from contribution c
		where c.giving_unit_id = ${id} and c.deleted_at is null and c.source like 'import:%'`);
	return {
		unit,
		year: y,
		years: years.rows.map((r) => r.y),
		currentEnvelope: assignments.find((x) => x.endDate === null)?.envelopeNumber ?? null,
		assignments,
		people: people.rows.map((p) => ({ id: p.id, name: `${p.preferred_name ?? p.first_name} ${p.last_name}` })),
		fundTotals: [...totals.values()].sort((a, b) => b.cents - a.cents),
		totalCents: list.reduce((n, c) => n + c.amountCents, 0),
		contributions: list,
		/** Gifts in offerings that are still open: not in the totals until the offering is closed. */
		pending: pendingRows.rows.map((r) => ({ id: r.id, giftDate: r.gift_date, fundName: r.fund_name, amountCents: Number(r.amount_cents), method: r.method, checkNumber: r.check_number, batchId: r.batch_id, batchLabel: r.label })),
		imported: imported.rows[0]?.through ? imported.rows[0] : null
	};
}

export const unitCreateSchema = z.object({
	kind: z.enum(['household', 'individual']),
	householdId: z.string().uuid().nullable().optional(),
	personId: z.string().uuid().nullable().optional(),
	name: z.string().trim().min(1).max(160),
	notes: optText(1000),
	envelopeNumber: envelope.optional(),
	startDate: isoDate.optional()
});

export async function createUnit(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'giving.edit');
	const data = unitCreateSchema.parse(input);
	if (data.kind === 'household' && !data.householdId) error(400, 'Pick the household.');
	if (data.kind === 'individual' && !data.personId) error(400, 'Pick the person.');
	return db.transaction(async (tx) => {
		const [row] = await tx
			.insert(schema.givingUnit)
			.values({
				kind: data.kind,
				householdId: data.kind === 'household' ? data.householdId : null,
				personId: data.kind === 'individual' ? data.personId : null,
				name: data.name,
				notes: data.notes
			})
			.returning();
		let assignment = null;
		if (data.envelopeNumber) {
			assignment = (await assignEnvelopeTx(tx, row.id, { envelopeNumber: data.envelopeNumber, startDate: data.startDate ?? `${new Date().getFullYear()}-01-01` })).assignment;
		}
		await audit(tx, a, { action: 'create', entity: 'giving_unit', entityId: row.id, after: { ...row, envelope: assignment } });
		return row;
	});
}

export const unitUpdateSchema = z.object({ name: z.string().trim().min(1).max(160).optional(), notes: optText(1000), active: z.boolean().optional() });

export async function updateUnit(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'giving.edit');
	const data = unitUpdateSchema.parse(input);
	return db.transaction(async (tx) => {
		const before = await loadUnit(tx, id);
		const [after] = await tx.update(schema.givingUnit).set({ ...data, updatedAt: new Date() }).where(eq(schema.givingUnit.id, id)).returning();
		await audit(tx, a, { action: 'update', entity: 'giving_unit', entityId: id, before, after });
		return after;
	});
}

export async function deleteUnit(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'giving.edit');
	return db.transaction(async (tx) => {
		const before = await loadUnit(tx, id);
		const [after] = await tx.update(schema.givingUnit).set({ deletedAt: new Date(), active: false }).where(eq(schema.givingUnit.id, id)).returning();
		await tx.update(schema.envelopeAssignment).set({ endDate: new Date().toISOString().slice(0, 10) }).where(and(eq(schema.envelopeAssignment.givingUnitId, id), isNull(schema.envelopeAssignment.endDate)));
		await audit(tx, a, { action: 'delete', entity: 'giving_unit', entityId: id, before, after });
		return { ok: true };
	});
}

/** The household's giving unit and its current envelope, for the household page (giving.view only). */
export async function unitForHousehold(actor: Actor | null, householdId: string) {
	requireAny(actor, 'giving.view');
	const r = await db.execute<{ id: string; envelope_number: string | null }>(sql`
		select gu.id, (select ea.envelope_number from envelope_assignment ea where ea.giving_unit_id = gu.id and ea.end_date is null limit 1) as envelope_number
		from giving_unit gu where gu.deleted_at is null and gu.kind = 'household' and gu.household_id = ${householdId} limit 1`);
	return r.rows[0] ? { id: r.rows[0].id, envelopeNumber: r.rows[0].envelope_number } : null;
}

// ---------------------------------------------------------------------------
// Funds
// ---------------------------------------------------------------------------

export const fundSchema = z.object({
	name: z.string().trim().min(1).max(80),
	code: optText(20),
	deductible: z.boolean().default(true),
	active: z.boolean().default(true),
	faithPromise: z.boolean().default(false),
	sortOrder: z.number().int().optional()
});


/** New funds go to the end of the list unless a position is given. */
export async function nextFundSortOrder(q: Q) {
	const [r] = (await q.execute<{ n: number }>(sql`select coalesce(max(sort_order), 0)::int + 1 as n from fund`)).rows;
	return r.n;
}

export async function listFunds(actor: Actor | null) {
	requireAny(actor, 'giving.view', 'giving.batch', 'giving.entry');
	return db.select().from(schema.fund).where(isNull(schema.fund.deletedAt)).orderBy(asc(schema.fund.sortOrder), asc(schema.fund.name));
}

export async function createFund(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'giving.edit');
	const data = fundSchema.parse(input);
	return db.transaction(async (tx) => {
		// Only one fund is the faith promise fund: marking one clears the other (noted on this row).
		const cleared = data.faithPromise ? await tx.update(schema.fund).set({ faithPromise: false }).where(eq(schema.fund.faithPromise, true)).returning({ id: schema.fund.id }) : [];
		const [row] = await tx.insert(schema.fund).values({ ...data, sortOrder: data.sortOrder ?? (await nextFundSortOrder(tx)) }).returning();
		await audit(tx, a, { action: 'create', entity: 'fund', entityId: row.id, after: row, meta: cleared.length ? { faithPromiseClearedFrom: cleared.map((c) => c.id) } : undefined });
		return row;
	});
}

export async function updateFund(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'giving.edit');
	const data = z.object({ name: fundSchema.shape.name, code: fundSchema.shape.code, deductible: z.boolean(), active: z.boolean(), faithPromise: z.boolean(), sortOrder: z.number().int() }).partial().parse(input);
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.fund).where(and(eq(schema.fund.id, id), isNull(schema.fund.deletedAt)));
		if (!before) error(404, 'Fund not found.');
		const cleared = data.faithPromise ? await tx.update(schema.fund).set({ faithPromise: false }).where(and(eq(schema.fund.faithPromise, true), sql`${schema.fund.id} <> ${id}`)).returning({ id: schema.fund.id }) : [];
		const [after] = await tx.update(schema.fund).set({ ...data, updatedAt: new Date() }).where(eq(schema.fund.id, id)).returning();
		await audit(tx, a, { action: 'update', entity: 'fund', entityId: id, before, after, meta: cleared.length ? { faithPromiseClearedFrom: cleared.map((c) => c.id) } : undefined });
		return after;
	});
}

export async function deleteFund(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'giving.edit');
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.fund).where(and(eq(schema.fund.id, id), isNull(schema.fund.deletedAt)));
		if (!before) error(404, 'Fund not found.');
		const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from contribution where fund_id = ${id} and deleted_at is null`)).rows;
		if (n > 0) error(409, 'This fund has gifts recorded. Mark it inactive instead.');
		const [after] = await tx.update(schema.fund).set({ deletedAt: new Date(), active: false }).where(eq(schema.fund.id, id)).returning();
		await audit(tx, a, { action: 'delete', entity: 'fund', entityId: id, before, after });
		return { ok: true };
	});
}

// ---------------------------------------------------------------------------
// Contributions (arrive through import in phase 1; corrections allowed)
// ---------------------------------------------------------------------------

async function loadContribution(q: Q, id: string) {
	if (!z.string().uuid().safeParse(id).success) error(404, 'Gift not found.');
	const [c] = await q.select().from(schema.contribution).where(and(eq(schema.contribution.id, id), isNull(schema.contribution.deletedAt)));
	if (!c) error(404, 'Gift not found.');
	return c;
}

export async function getContribution(actor: Actor | null, id: string) {
	requireAny(actor, 'giving.view');
	return loadContribution(db, id);
}

/**
 * Corrects an imported gift by voiding it (it stays in the audit trail and leaves totals and statements).
 * Treasurer only, with a written reason. Gifts entered in an offering are corrected inside the offering
 * (reopened by the Treasurer if it is closed), never here. There is no hard delete.
 */
export async function voidContribution(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'giving.edit');
	return db.transaction(async (tx) => {
		const before = await loadContribution(tx, id);
		if (before.batchId) error(409, 'This gift was entered in an offering. Correct it inside that offering (the Treasurer can reopen a closed one).');
		const { reason } = z.object({ reason: z.string().trim().min(5, 'Write the reason for the correction (at least a few words).').max(1000) }).parse(input);
		const [after] = await tx.update(schema.contribution).set({ deletedAt: new Date(), updatedAt: new Date() }).where(eq(schema.contribution.id, id)).returning();
		await audit(tx, a, { action: 'void', entity: 'contribution', entityId: id, before, after, meta: { reason } });
		return { ok: true };
	});
}

/**
 * A noncash gift (property, not money). The church describes it and assigns no value, so it carries
 * no amount into any total (IRC 170(f)(8)(B)). The donor's own estimate only decides the Form 8283 note.
 */
export const noncashSchema = z.object({
	giftDate: isoDate,
	fundId: z.string().uuid({ message: 'Pick the fund.' }),
	description: z.string().trim().min(3, 'Describe the item (what it is and its condition).').max(1000),
	estimate: z.enum(NONCASH_ESTIMATES).nullable().optional(),
	notes: optText(1000)
});

export async function recordNoncash(actor: Actor | null, unitId: string, input: unknown) {
	const a = requireAny(actor, 'giving.edit');
	const data = noncashSchema.parse(input);
	return db.transaction(async (tx) => {
		await loadUnit(tx, unitId);
		const [f] = await tx.select().from(schema.fund).where(and(eq(schema.fund.id, data.fundId), isNull(schema.fund.deletedAt)));
		if (!f) error(400, 'That fund is not in use.');
		const envelopeNumber = await envelopeOn(tx, unitId, data.giftDate);
		const [row] = await tx
			.insert(schema.contribution)
			.values({ givingUnitId: unitId, fundId: data.fundId, giftDate: data.giftDate, amountCents: 0, method: 'noncash', source: 'manual', envelopeNumber, noncashDescription: data.description, noncashEstimate: data.estimate ?? null, notes: data.notes })
			.returning();
		await audit(tx, a, { action: 'create', entity: 'contribution', entityId: row.id, after: row });
		return { ...row, note: noncashNote(row.noncashEstimate) };
	});
}

/** Giving by fund for a year, by month, with last year's total for comparison. */
export async function fundReport(actor: Actor | null, year: number) {
	requireAny(actor, 'giving.view');
	if (!Number.isInteger(year)) error(400, 'Pick a year.');
	const rows = await db.execute<{ fund_id: string; name: string; deductible: boolean; m: number | null; y: number | null; cents: string | null }>(sql`
		select f.id as fund_id, f.name, f.deductible, extract(month from c.gift_date)::int as m, extract(year from c.gift_date)::int as y, sum(c.amount_cents) as cents
		from fund f left join contribution c on c.fund_id = f.id and ${COUNTED} and extract(year from c.gift_date) in (${year}, ${year - 1})
		where f.deleted_at is null
		group by f.id, f.name, f.deductible, f.sort_order, m, y
		order by f.sort_order, f.name`);
	const funds = new Map<string, { fundId: string; name: string; deductible: boolean; months: number[]; totalCents: number; priorYearCents: number }>();
	for (const r of rows.rows) {
		const f = funds.get(r.fund_id) ?? { fundId: r.fund_id, name: r.name, deductible: r.deductible, months: Array(12).fill(0), totalCents: 0, priorYearCents: 0 };
		const cents = Number(r.cents ?? 0);
		if (r.y === year && r.m) {
			f.months[r.m - 1] += cents;
			f.totalCents += cents;
		} else if (r.y === year - 1) f.priorYearCents += cents;
		funds.set(r.fund_id, f);
	}
	const list = [...funds.values()];
	return {
		year,
		funds: list,
		months: Array.from({ length: 12 }, (_, i) => list.reduce((n, f) => n + f.months[i], 0)),
		totalCents: list.reduce((n, f) => n + f.totalCents, 0),
		priorYearCents: list.reduce((n, f) => n + f.priorYearCents, 0)
	};
}

export const givingByFundSchema = z.object({ from: isoDate, to: isoDate, unitId: z.string().uuid().optional() });

/**
 * Counted gifts by fund for a date range: the whole church, or one giving unit. The same counted-gift rule
 * as the reports (closed offerings and direct gifts; voided gifts never count). giving.view.
 */
export async function givingByFund(actor: Actor | null, input: unknown) {
	requireAny(actor, 'giving.view');
	const d = givingByFundSchema.parse(input);
	if (d.from > d.to) error(400, 'The start date is after the end date.');
	if (d.unitId) await loadUnit(db, d.unitId);
	const rows = await db.execute<{ fund_id: string; name: string; deductible: boolean; cents: string; gifts: number }>(sql`
		select f.id as fund_id, f.name, f.deductible, sum(c.amount_cents) as cents, count(*)::int as gifts
		from contribution c join fund f on f.id = c.fund_id
		where ${COUNTED} and c.gift_date between ${d.from} and ${d.to} ${d.unitId ? sql`and c.giving_unit_id = ${d.unitId}` : sql``}
		group by f.id, f.name, f.deductible, f.sort_order
		order by f.sort_order, f.name`);
	const funds = rows.rows.map((r) => ({ fundId: r.fund_id, fund: r.name, deductible: r.deductible, cents: Number(r.cents), gifts: r.gifts }));
	return { from: d.from, to: d.to, unitId: d.unitId ?? null, funds, totalCents: funds.reduce((n, f) => n + f.cents, 0) };
}
