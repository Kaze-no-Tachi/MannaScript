/**
 * Bank deposits: closed offerings and direct gifts grouped as they go to the bank, so the bank statement
 * can be matched. Each closed offering and each direct gift is in at most one deposit; noncash gifts and
 * card or transfer gifts never are. Deposits are about bank matching only: giving totals and statements
 * do not change.
 *
 * Counters (giving.batch) and the Treasurer build and print deposits; marking one deposited needs
 * giving.edit. Deposit screens and slips show check numbers and amounts, never giver names, so a counter
 * building a deposit still never sees who gave what.
 */
import { error } from '@sveltejs/kit';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { can, requireAny, type Actor } from '../actor';
import { isoDate, optText, today } from './common';
import { depositTotals } from '#lib/deposits';

const BUILD = ['giving.batch', 'giving.entry', 'giving.edit'] as const;
const VIEW = ['giving.batch', 'giving.entry', 'giving.view'] as const;

// ---------------------------------------------------------------------------
// Settings: the bank accounts deposits go to
// ---------------------------------------------------------------------------

export async function depositAccounts(q: Q = db) {
	const [row] = await q.select().from(schema.setting).where(eq(schema.setting.key, 'deposits'));
	return ((row?.value as { accounts?: string[] } | undefined)?.accounts ?? []) as string[];
}

export async function updateDepositAccounts(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'giving.edit');
	const { accounts } = z.object({ accounts: z.array(z.string().trim().min(1).max(80)).max(20) }).parse(input);
	const before = await depositAccounts();
	await db.transaction(async (tx) => {
		await tx.insert(schema.setting).values({ key: 'deposits', value: { accounts } }).onConflictDoUpdate({ target: schema.setting.key, set: { value: { accounts }, updatedAt: sql`now()` } });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'deposits', before: { accounts: before }, after: { accounts } });
	});
	return { accounts };
}

// ---------------------------------------------------------------------------
// Items: closed offerings and direct gifts
// ---------------------------------------------------------------------------

type OfferingItem = { kind: 'offering'; id: string; date: string; label: string; cashCents: number; checks: { checkNumber: string | null; amountCents: number }[]; otherCents: number };
type GiftItem = { kind: 'gift'; id: string; date: string; label: string; cashCents: number; checks: { checkNumber: string | null; amountCents: number }[]; otherCents: number };
export type Item = OfferingItem | GiftItem;

/** Offerings and direct gifts: in a deposit (depositId), or not yet in any (depositId null). */
async function items(q: Q, depositId: string | null): Promise<Item[]> {
	const offerings = await q.execute<{ id: string; batch_date: string; label: string; entry_id: string | null; method: string; check_number: string | null; cents: string }>(sql`
		select b.id, b.batch_date, b.label, c.entry_id, c.method, c.check_number, sum(c.amount_cents) as cents
		from giving_batch b left join contribution c on c.batch_id = b.id and c.deleted_at is null
		where b.status = 'closed' and ${depositId ? sql`b.deposit_id = ${depositId}` : sql`b.deposit_id is null`}
		group by b.id, b.batch_date, b.label, c.entry_id, c.method, c.check_number
		order by b.batch_date, b.label`);
	const byBatch = new Map<string, OfferingItem>();
	for (const r of offerings.rows) {
		let it = byBatch.get(r.id);
		if (!it) byBatch.set(r.id, (it = { kind: 'offering', id: r.id, date: r.batch_date, label: r.label, cashCents: 0, checks: [], otherCents: 0 }));
		const cents = Number(r.cents ?? 0);
		if (r.method === 'cash') it.cashCents += cents;
		else if (r.method === 'check') it.checks.push({ checkNumber: r.check_number, amountCents: cents });
		else if (r.method === 'other') it.otherCents += cents;
	}
	const gifts = await q.execute<{ entry_id: string; gift_date: string; method: string; check_number: string | null; cents: string }>(sql`
		select c.entry_id, min(c.gift_date) as gift_date, min(c.method) as method, min(c.check_number) as check_number, sum(c.amount_cents) as cents
		from contribution c
		where c.source = 'direct' and c.batch_id is null and c.deleted_at is null and c.method in ('cash', 'check')
			and ${depositId ? sql`c.deposit_id = ${depositId}` : sql`c.deposit_id is null`}
		group by c.entry_id order by min(c.gift_date)`);
	const out: Item[] = [...byBatch.values()];
	for (const g of gifts.rows) {
		const cents = Number(g.cents);
		out.push({ kind: 'gift', id: g.entry_id, date: g.gift_date, label: g.method === 'check' ? `Gift outside offerings, check ${g.check_number ?? ''}`.trim() : 'Gift outside offerings, cash', cashCents: g.method === 'cash' ? cents : 0, checks: g.method === 'check' ? [{ checkNumber: g.check_number, amountCents: cents }] : [], otherCents: 0 });
	}
	return out.sort((x, y) => x.date.localeCompare(y.date));
}

/** Not yet in any deposit: for the Deposits page and the menu badge. */
export async function undeposited(actor: Actor | null) {
	requireAny(actor, ...VIEW);
	const list = await items(db, null);
	return { items: list, totals: depositTotals(list) };
}

/** Direct gifts not yet in a deposit (the Gifts outside offerings badge). */
export async function undepositedGiftCount() {
	const [r] = (await db.execute<{ n: number }>(sql`
		select count(distinct entry_id)::int as n from contribution
		where source = 'direct' and batch_id is null and deleted_at is null and method in ('cash', 'check') and deposit_id is null`)).rows;
	return r.n;
}

// ---------------------------------------------------------------------------
// Deposits
// ---------------------------------------------------------------------------

async function loadDeposit(q: Q, id: string) {
	if (!z.string().uuid().safeParse(id).success) error(404, 'Deposit not found.');
	const [d] = await q.select().from(schema.deposit).where(eq(schema.deposit.id, id));
	if (!d) error(404, 'Deposit not found.');
	return d;
}

export async function listDeposits(actor: Actor | null, year?: number) {
	requireAny(actor, ...VIEW);
	const y = year ?? Number(today().slice(0, 4));
	const deposits = await db.select().from(schema.deposit).where(sql`extract(year from ${schema.deposit.depositDate}) = ${y}`).orderBy(schema.deposit.depositDate);
	const rows = [];
	for (const d of deposits) {
		const t = depositTotals(await items(db, d.id));
		rows.push({ id: d.id, depositDate: d.depositDate, accountName: d.accountName, status: d.status, bankReference: d.bankReference, ...t });
	}
	const months = new Map<string, { month: string; deposits: typeof rows; totalCents: number }>();
	for (const r of rows) {
		const m = r.depositDate.slice(0, 7);
		const g = months.get(m) ?? { month: m, deposits: [], totalCents: 0 };
		g.deposits.push(r);
		g.totalCents += r.totalCents;
		months.set(m, g);
	}
	return { year: y, months: [...months.values()].reverse() };
}

export const depositCreateSchema = z.object({ depositDate: isoDate, accountName: optText(80) });

export async function createDeposit(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, ...BUILD);
	const d = depositCreateSchema.parse(input);
	return db.transaction(async (tx) => {
		const [row] = await tx.insert(schema.deposit).values({ depositDate: d.depositDate, accountName: d.accountName ?? null, createdBy: a.userId }).returning();
		await audit(tx, a, { action: 'create', entity: 'deposit', entityId: row.id, after: row });
		return row;
	});
}

export async function getDeposit(actor: Actor | null, id: string) {
	const a = requireAny(actor, ...VIEW);
	const d = await loadDeposit(db, id);
	const inIt = await items(db, id);
	const totals = depositTotals(inIt);
	const deposited = d.status === 'deposited' ? { cashCents: d.cashCents ?? 0, checkCents: d.checkCents ?? 0, totalCents: (d.cashCents ?? 0) + (d.checkCents ?? 0) } : null;
	return {
		deposit: d,
		items: inIt,
		totals,
		/** For a deposited deposit: what changed since (a void after the bank took it). */
		difference: deposited ? { cashCents: totals.cashCents - deposited.cashCents, checkCents: totals.checkCents - deposited.checkCents, totalCents: totals.totalCents - deposited.totalCents, deposited } : null,
		candidates: d.status === 'open' ? await items(db, null) : [],
		accounts: await depositAccounts(),
		can: { build: d.status === 'open' && (can(a, 'giving.batch') || can(a, 'giving.entry') || can(a, 'giving.edit')), markDeposited: d.status === 'open' && can(a, 'giving.edit'), note: d.status === 'deposited' && can(a, 'giving.edit') }
	};
}

export const itemsSchema = z.object({
	add: z.object({ offerings: z.array(z.string().uuid()).default([]), gifts: z.array(z.string().uuid()).default([]) }).default({ offerings: [], gifts: [] }),
	remove: z.object({ offerings: z.array(z.string().uuid()).default([]), gifts: z.array(z.string().uuid()).default([]) }).default({ offerings: [], gifts: [] })
});

/** Moves offerings and direct gifts into or out of an open deposit. An item already in another deposit is refused. */
export async function changeItems(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, ...BUILD);
	const d = itemsSchema.parse(input);
	return db.transaction(async (tx) => {
		const dep = await loadDeposit(tx, id);
		await tx.execute(sql`select id from deposit where id = ${id} for update`);
		if (dep.status !== 'open') error(409, 'This deposit has been deposited and is locked.');
		if (d.add.offerings.length) {
			const rows = await tx.update(schema.givingBatch).set({ depositId: id }).where(and(inArray(schema.givingBatch.id, d.add.offerings), eq(schema.givingBatch.status, 'closed'), isNull(schema.givingBatch.depositId))).returning({ id: schema.givingBatch.id });
			if (rows.length !== new Set(d.add.offerings).size) error(409, 'An offering is already in a deposit, or is not closed yet.');
		}
		if (d.add.gifts.length) {
			const rows = await tx
				.update(schema.contribution)
				.set({ depositId: id })
				.where(and(inArray(schema.contribution.entryId, d.add.gifts), eq(schema.contribution.source, 'direct'), isNull(schema.contribution.batchId), isNull(schema.contribution.deletedAt), isNull(schema.contribution.depositId), sql`${schema.contribution.method} in ('cash', 'check')`))
				.returning({ entryId: schema.contribution.entryId });
			if (new Set(rows.map((r) => r.entryId)).size !== new Set(d.add.gifts).size) error(409, 'A gift is already in a deposit, or cannot go in one.');
		}
		if (d.remove.offerings.length) await tx.update(schema.givingBatch).set({ depositId: null }).where(and(inArray(schema.givingBatch.id, d.remove.offerings), eq(schema.givingBatch.depositId, id)));
		if (d.remove.gifts.length) await tx.update(schema.contribution).set({ depositId: null }).where(and(inArray(schema.contribution.entryId, d.remove.gifts), eq(schema.contribution.depositId, id)));
		await audit(tx, a, { action: 'update', entity: 'deposit', entityId: id, after: d, meta: { change: 'items' } });
		return depositTotals(await items(tx, id));
	});
}

export const depositedSchema = z.object({ depositDate: isoDate, bankReference: optText(80) });

/** Locks the deposit with the date and optional bank reference, keeping the totals as deposited. */
export async function markDeposited(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'giving.edit');
	const d = depositedSchema.parse(input);
	return db.transaction(async (tx) => {
		const before = await loadDeposit(tx, id);
		if (before.status !== 'open') error(409, 'This deposit is already marked deposited.');
		const list = await items(tx, id);
		if (!list.length) error(409, 'Add at least one offering or gift before marking the deposit deposited.');
		const t = depositTotals(list);
		const [after] = await tx
			.update(schema.deposit)
			.set({ status: 'deposited', depositDate: d.depositDate, bankReference: d.bankReference ?? null, depositedBy: a.userId, depositedAt: new Date(), cashCents: t.cashCents, checkCents: t.checkCents, updatedAt: new Date() })
			.where(eq(schema.deposit.id, id))
			.returning();
		await audit(tx, a, { action: 'close', entity: 'deposit', entityId: id, before: { status: 'open' }, after: { status: 'deposited', depositDate: d.depositDate, bankReference: d.bankReference ?? null, ...t } });
		return after;
	});
}

/** A note explaining a difference after deposit (a gift voided after the bank took it). */
export async function setDifferenceNote(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'giving.edit');
	const { note } = z.object({ note: z.string().trim().max(1000) }).parse(input);
	return db.transaction(async (tx) => {
		const before = await loadDeposit(tx, id);
		if (before.status !== 'deposited') error(409, 'Notes on differences are for deposited deposits.');
		const [after] = await tx.update(schema.deposit).set({ differenceNote: note || null, updatedAt: new Date() }).where(eq(schema.deposit.id, id)).returning();
		await audit(tx, a, { action: 'update', entity: 'deposit', entityId: id, before: { differenceNote: before.differenceNote }, after: { differenceNote: after.differenceNote } });
		return after;
	});
}

/** Removes an open deposit, freeing its items. */
export async function deleteDeposit(actor: Actor | null, id: string) {
	const a = requireAny(actor, ...BUILD);
	return db.transaction(async (tx) => {
		const before = await loadDeposit(tx, id);
		if (before.status !== 'open') error(409, 'A deposited deposit cannot be removed.');
		await tx.update(schema.givingBatch).set({ depositId: null }).where(eq(schema.givingBatch.depositId, id));
		await tx.update(schema.contribution).set({ depositId: null }).where(eq(schema.contribution.depositId, id));
		await tx.delete(schema.deposit).where(eq(schema.deposit.id, id));
		await audit(tx, a, { action: 'delete', entity: 'deposit', entityId: id, before });
		return { ok: true };
	});
}

/** Data for the deposit slip PDF. */
export async function depositSlipData(actor: Actor | null, id: string) {
	const a = requireAny(actor, ...VIEW);
	const detail = await getDeposit(a, id);
	const checks = detail.items.flatMap((i) => i.checks).sort((x, y) => (x.checkNumber ?? '').localeCompare(y.checkNumber ?? '', undefined, { numeric: true }));
	return { ...detail, checks, actor: a };
}
