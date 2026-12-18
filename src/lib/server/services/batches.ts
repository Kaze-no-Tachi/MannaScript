/**
 * Weekly giving entry in counted batches.
 *
 * - A counter opens a batch and enters the expected cash and check totals first.
 * - Gifts are entered by envelope number (the name shows as soon as the number is typed), one amount
 *   per fund, with the method and the check number. Loose cash goes on an anonymous line.
 * - The batch closes only when the entered cash and checks equal the counted totals, and, when the
 *   church requires it, after a second counter signs off at the same table.
 * - Closed batches are locked. Reopening needs giving.edit (the Treasurer) and a written reason.
 * - Counters see only open batches they opened. They never see past giving.
 */
import { error } from '@sveltejs/kit';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { symmetricDecrypt } from 'better-auth/crypto';
import { createOTP } from '@better-auth/utils/otp';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { can, canAny, requireAny, type Actor } from '../actor';
import { verifyPassword } from '../password';
import { getAuth } from '../auth';
import { isoDate, optText } from './common';
import { unitForEnvelope } from './giving';
import { hasGivingPermission } from '$lib/permissions';
import { benefitStatus } from '$lib/givingRules';

type Batch = typeof schema.givingBatch.$inferSelect;

// ---------------------------------------------------------------------------
// Settings: is a second counter's sign-off required?
// ---------------------------------------------------------------------------

export async function getGivingSettings(actor: Actor | null) {
	requireAny(actor, 'giving.batch', 'giving.entry', 'giving.view');
	const [row] = await db.select().from(schema.setting).where(eq(schema.setting.key, 'giving'));
	return { secondCounterRequired: Boolean((row?.value as { secondCounterRequired?: boolean } | undefined)?.secondCounterRequired) };
}

export async function updateGivingSettings(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'giving.edit');
	const after = z.object({ secondCounterRequired: z.boolean() }).parse(input);
	const before = await getGivingSettings(a);
	await db.transaction(async (tx) => {
		await tx.insert(schema.setting).values({ key: 'giving', value: after }).onConflictDoUpdate({ target: schema.setting.key, set: { value: after, updatedAt: sql`now()` } });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'giving', before, after });
	});
	return after;
}

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------

/** Treasurers and pastors see every batch; a counter sees only an open batch they opened. Others get 404. */
function canSee(actor: Actor, b: Batch) {
	if (canAny(actor, 'giving.view', 'giving.entry')) return true;
	return can(actor, 'giving.batch') && b.openedBy === actor.userId && b.status === 'open';
}

/** Entering, signing off and closing: the Treasurer on any open batch, a counter on their own open batch. */
function canWork(actor: Actor, b: Batch) {
	if (can(actor, 'giving.entry')) return true;
	return can(actor, 'giving.batch') && b.openedBy === actor.userId;
}

async function loadBatch(q: Q, actor: Actor, id: string, opts: { work?: boolean; open?: boolean } = {}) {
	if (!z.string().uuid().safeParse(id).success) error(404, 'Offering not found.');
	const [b] = await q.select().from(schema.givingBatch).where(eq(schema.givingBatch.id, id));
	if (!b || !canSee(actor, b)) error(404, 'Offering not found.');
	if (opts.work && !canWork(actor, b)) error(403, 'Only the counter who opened this offering, or the Treasurer, can change it.');
	if (opts.open && b.status !== 'open') error(409, 'This offering is closed. The Treasurer can reopen it with a reason.');
	return b;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export async function listBatches(actor: Actor | null, opts: { year?: number } = {}) {
	const a = requireAny(actor, 'giving.batch', 'giving.entry', 'giving.view');
	const seeAll = canAny(a, 'giving.view', 'giving.entry');
	const rows = await db.execute<Record<string, unknown>>(sql`
		select b.*, u.name as opened_by_name,
			coalesce((select sum(c.amount_cents) from contribution c where c.batch_id = b.id and c.deleted_at is null and c.method = 'cash'), 0) as cash_cents,
			coalesce((select sum(c.amount_cents) from contribution c where c.batch_id = b.id and c.deleted_at is null and c.method = 'check'), 0) as check_cents,
			coalesce((select sum(c.amount_cents) from contribution c where c.batch_id = b.id and c.deleted_at is null), 0) as total_cents,
			(select count(distinct c.entry_id)::int from contribution c where c.batch_id = b.id and c.deleted_at is null) as entries
		from giving_batch b left join "user" u on u.id = b.opened_by
		where ${seeAll ? sql`true` : sql`b.opened_by = ${a.userId} and b.status = 'open'`}
			${opts.year ? sql`and extract(year from b.batch_date) = ${opts.year}` : sql``}
		order by b.status = 'open' desc, b.batch_date desc, b.created_at desc
		limit 300`);
	return rows.rows.map((r) => ({
		id: r.id as string,
		batchDate: r.batch_date as string,
		label: r.label as string,
		status: r.status as string,
		openedByName: (r.opened_by_name as string) ?? '',
		expectedCashCents: Number(r.expected_cash_cents),
		expectedCheckCents: Number(r.expected_check_cents),
		cashCents: Number(r.cash_cents),
		checkCents: Number(r.check_cents),
		totalCents: Number(r.total_cents),
		entries: r.entries as number
	}));
}

function summarize(b: Batch, lines: { method: string; amountCents: number }[], secondCounterRequired: boolean) {
	const cash = lines.filter((l) => l.method === 'cash').reduce((n, l) => n + l.amountCents, 0);
	const check = lines.filter((l) => l.method === 'check').reduce((n, l) => n + l.amountCents, 0);
	const other = lines.filter((l) => l.method === 'other').reduce((n, l) => n + l.amountCents, 0);
	const cashDiff = cash - b.expectedCashCents;
	const checkDiff = check - b.expectedCheckCents;
	const problems: string[] = [];
	if (cashDiff !== 0) problems.push(`Cash entered is ${cashDiff > 0 ? 'over' : 'under'} the count by ${(Math.abs(cashDiff) / 100).toFixed(2)}.`);
	if (checkDiff !== 0) problems.push(`Checks entered are ${checkDiff > 0 ? 'over' : 'under'} the count by ${(Math.abs(checkDiff) / 100).toFixed(2)}.`);
	if (!lines.length) problems.push('No gifts have been entered.');
	if (secondCounterRequired && !b.secondSignedAt) problems.push('A second counter needs to sign off.');
	return { cashCents: cash, checkCents: check, otherCents: other, totalCents: cash + check + other, cashDiffCents: cashDiff, checkDiffCents: checkDiff, balanced: cashDiff === 0 && checkDiff === 0, problems };
}

export async function getBatch(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'giving.batch', 'giving.entry', 'giving.view');
	const b = await loadBatch(db, a, id);
	const rows = await db.execute<{ id: string; entry_id: string; envelope_number: string | null; giving_unit_id: string | null; unit_name: string | null; fund_id: string; fund_name: string; amount_cents: string; method: string; check_number: string | null; created_at: string; benefit_description: string | null; benefit_value_cents: string | null; benefit_token: boolean }>(sql`
		select c.id, c.entry_id, c.envelope_number, c.giving_unit_id, gu.name as unit_name, c.fund_id, f.name as fund_name, c.amount_cents, c.method, c.check_number, c.created_at, c.benefit_description, c.benefit_value_cents, c.benefit_token
		from contribution c join fund f on f.id = c.fund_id left join giving_unit gu on gu.id = c.giving_unit_id
		where c.batch_id = ${b.id} and c.deleted_at is null
		order by c.created_at desc, f.sort_order`);
	const lines = rows.rows.map((r) => ({
		id: r.id, entryId: r.entry_id, envelopeNumber: r.envelope_number, givingUnitId: r.giving_unit_id, name: r.unit_name, fundId: r.fund_id, fundName: r.fund_name, amountCents: Number(r.amount_cents), method: r.method, checkNumber: r.check_number,
		benefit: r.benefit_description ? { description: r.benefit_description, valueCents: Number(r.benefit_value_cents ?? 0), token: r.benefit_token, status: benefitStatus(Number(r.amount_cents), Number(r.benefit_value_cents ?? 0), r.benefit_token, b.batchDate) } : null
	}));
	type Benefit = (typeof lines)[number]['benefit'];
	const entries: { entryId: string; contributionId: string; envelopeNumber: string | null; givingUnitId: string | null; name: string | null; method: string; checkNumber: string | null; gifts: { fundName: string; amountCents: number }[]; totalCents: number; benefit: Benefit }[] = [];
	for (const l of lines) {
		let e = entries.find((x) => x.entryId === l.entryId);
		if (!e) {
			e = { entryId: l.entryId, contributionId: l.id, envelopeNumber: l.envelopeNumber, givingUnitId: l.givingUnitId, name: l.name, method: l.method, checkNumber: l.checkNumber, gifts: [], totalCents: 0, benefit: l.benefit };
			entries.push(e);
		}
		e.gifts.push({ fundName: l.fundName, amountCents: l.amountCents });
		e.totalCents += l.amountCents;
	}
	const settings = await getGivingSettings(a);
	const [opener] = await db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, b.openedBy));
	return {
		batch: { ...b, openedByName: opener?.name ?? '' },
		entries,
		summary: summarize(b, lines, settings.secondCounterRequired),
		secondCounterRequired: settings.secondCounterRequired,
		can: { work: canWork(a, b) && b.status === 'open', reopen: can(a, 'giving.edit') && b.status === 'closed' }
	};
}

// ---------------------------------------------------------------------------
// Opening, entering, closing
// ---------------------------------------------------------------------------

const money = z.number().int().min(0).max(100_000_000);

export const batchCreateSchema = z.object({
	batchDate: isoDate,
	label: z.string().trim().min(1).max(80),
	expectedCashCents: money,
	expectedCheckCents: money,
	notes: optText(1000)
});

export async function createBatch(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'giving.batch', 'giving.entry');
	const data = batchCreateSchema.parse(input);
	return db.transaction(async (tx) => {
		const [row] = await tx.insert(schema.givingBatch).values({ ...data, openedBy: a.userId }).returning();
		await audit(tx, a, { action: 'create', entity: 'giving_batch', entityId: row.id, after: row });
		return row;
	});
}

export const batchUpdateSchema = batchCreateSchema.partial();

export async function updateBatch(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'giving.batch', 'giving.entry');
	return db.transaction(async (tx) => {
		const before = await loadBatch(tx, a, id, { work: true, open: true });
		const data = batchUpdateSchema.parse(input);
		const [after] = await tx
			.update(schema.givingBatch)
			.set({ ...data, secondCounterUserId: null, secondCounterName: null, secondSignedAt: null, updatedAt: new Date() })
			.where(eq(schema.givingBatch.id, id))
			.returning();
		await audit(tx, a, { action: 'update', entity: 'giving_batch', entityId: id, before, after });
		return after;
	});
}

/** Removes an open batch that has no gifts in it (opened by mistake). */
export async function deleteBatch(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'giving.batch', 'giving.entry');
	return db.transaction(async (tx) => {
		const before = await loadBatch(tx, a, id, { work: true, open: true });
		const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from contribution where batch_id = ${id} and deleted_at is null`)).rows;
		if (n > 0) error(409, 'Remove the gifts in this offering first.');
		await tx.execute(sql`delete from contribution where batch_id = ${id}`);
		await tx.delete(schema.givingBatch).where(eq(schema.givingBatch.id, id));
		await audit(tx, a, { action: 'delete', entity: 'giving_batch', entityId: id, before });
		return { ok: true };
	});
}

/** One amount per fund, shared by offering entry and Record a gift. */
export const giftLinesSchema = z
	.array(z.object({ fundId: z.string().uuid(), amountCents: z.number({ message: 'Enter an amount.' }).int().min(1, 'Enter an amount.').max(100_000_000, 'That amount is too large.') }))
	.min(1, 'Enter an amount.')
	.max(20);

/** Goods or services the giver received for this payment (a banquet ticket), with a good-faith estimate of their value. */
export const benefitSchema = z
	.object({
		description: z.string().trim().min(1, 'Describe what the giver received.').max(300),
		valueCents: z.number({ message: 'Enter the estimated value.' }).int().min(1, 'Enter the estimated value.').max(100_000_000),
		token: z.boolean().default(false)
	})
	.nullable()
	.optional();

/**
 * One gift entry. The method follows from what was typed: a check number means a check, no check
 * number means cash. "other" (card, bank transfer) is only used when asked for explicitly.
 */
export const entrySchema = z
	.object({
		envelopeNumber: z.string().trim().max(12).optional(),
		anonymous: z.boolean().optional(),
		method: z.enum(['cash', 'check', 'other']).optional(),
		checkNumber: optText(30),
		gifts: giftLinesSchema,
		benefit: benefitSchema
	})
	.refine((e) => e.anonymous || (e.envelopeNumber && e.envelopeNumber.length > 0), { message: 'Type the envelope number, or tick Loose cash.', path: ['envelopeNumber'] })
	.refine((e) => !e.benefit || !e.anonymous, { message: 'A payment that bought something needs an envelope number, not Loose cash.', path: ['benefit'] })
	.refine((e) => !e.benefit || e.gifts.length === 1, { message: 'Enter a payment that bought something on its own, to one fund.', path: ['benefit'] })
	.refine((e) => !e.benefit || e.benefit.valueCents <= e.gifts[0].amountCents, { message: 'The value received cannot be more than the payment.', path: ['benefit'] });

export function entryMethod(e: { method?: 'cash' | 'check' | 'other'; checkNumber?: string | null }): 'cash' | 'check' | 'other' {
	if (e.method === 'other') return 'other';
	return e.checkNumber ? 'check' : 'cash';
}

/** Clears a second counter's sign-off: they signed off on totals that have now changed. */
async function clearSignOff(tx: Q, b: Batch) {
	if (b.secondSignedAt) await tx.update(schema.givingBatch).set({ secondCounterUserId: null, secondCounterName: null, secondSignedAt: null }).where(eq(schema.givingBatch.id, b.id));
}

export async function addEntry(actor: Actor | null, batchId: string, input: unknown) {
	const a = requireAny(actor, 'giving.batch', 'giving.entry');
	return db.transaction(async (tx) => {
		const b = await loadBatch(tx, a, batchId, { work: true, open: true });
		const data = entrySchema.parse(input);
		const method = entryMethod(data);
		let unitId: string | null = null;
		let envelope: string | null = null;
		if (!data.anonymous) {
			envelope = data.envelopeNumber!;
			unitId = await unitForEnvelope(tx, envelope, b.batchDate);
			if (!unitId) error(422, `No one has envelope ${envelope} on this date. Check the number, or tick Loose cash.`);
		}
		const funds = await tx.select({ id: schema.fund.id, name: schema.fund.name }).from(schema.fund).where(and(inArray(schema.fund.id, data.gifts.map((g) => g.fundId)), isNull(schema.fund.deletedAt), eq(schema.fund.active, true)));
		if (funds.length !== new Set(data.gifts.map((g) => g.fundId)).size) error(400, 'One of the funds is not in use.');
		const entryId = randomUUID();
		const rows = await tx
			.insert(schema.contribution)
			.values(
				data.gifts.map((g) => ({
					givingUnitId: unitId,
					fundId: g.fundId,
					giftDate: b.batchDate,
					amountCents: g.amountCents,
					method,
					checkNumber: method === 'check' ? data.checkNumber : null,
					batchRef: b.label,
					source: 'batch',
					envelopeNumber: envelope,
					batchId: b.id,
					entryId,
					benefitDescription: data.benefit?.description ?? null,
					benefitValueCents: data.benefit?.valueCents ?? null,
					benefitToken: data.benefit?.token ?? false
				}))
			)
			.returning();
		await clearSignOff(tx, b);
		await audit(tx, a, { action: 'create', entity: 'batch_entry', entityId: entryId, after: { batchId: b.id, envelopeNumber: envelope, method, checkNumber: method === 'check' ? data.checkNumber : null, gifts: rows.map((r) => ({ id: r.id, fundId: r.fundId, amountCents: r.amountCents })), benefit: data.benefit ?? null } });
		const [u] = unitId ? await tx.select({ name: schema.givingUnit.name }).from(schema.givingUnit).where(eq(schema.givingUnit.id, unitId)) : [null];
		const status = data.benefit ? benefitStatus(rows[0].amountCents, data.benefit.valueCents, data.benefit.token, b.batchDate) : null;
		return { entryId, name: u?.name ?? null, envelopeNumber: envelope, gifts: rows.length, contributionId: rows[0].id, disclosure: status?.disclosure ?? false };
	});
}

export async function deleteEntry(actor: Actor | null, batchId: string, entryId: string) {
	const a = requireAny(actor, 'giving.batch', 'giving.entry');
	if (!z.string().uuid().safeParse(entryId).success) error(404, 'Entry not found.');
	return db.transaction(async (tx) => {
		const b = await loadBatch(tx, a, batchId, { work: true, open: true });
		const rows = await tx.select().from(schema.contribution).where(and(eq(schema.contribution.batchId, b.id), eq(schema.contribution.entryId, entryId), isNull(schema.contribution.deletedAt)));
		if (!rows.length) error(404, 'Entry not found.');
		await tx.update(schema.contribution).set({ deletedAt: new Date() }).where(and(eq(schema.contribution.batchId, b.id), eq(schema.contribution.entryId, entryId)));
		await clearSignOff(tx, b);
		await audit(tx, a, { action: 'delete', entity: 'batch_entry', entityId: entryId, before: { batchId: b.id, envelopeNumber: rows[0].envelopeNumber, gifts: rows.map((r) => ({ id: r.id, fundId: r.fundId, amountCents: r.amountCents })) } });
		return { ok: true };
	});
}

/**
 * The second counter signs off at the same table with their own email, password and (if they use it)
 * two-factor code. They must be a different person who could count giving.
 */
export async function signOff(actor: Actor | null, batchId: string, input: unknown) {
	const a = requireAny(actor, 'giving.batch', 'giving.entry');
	const b = await loadBatch(db, a, batchId, { work: true, open: true });
	const { email, password, code } = z.object({ email: z.string().trim().email(), password: z.string().min(1), code: z.string().trim().optional() }).parse(input);
	const refuse = async (reason: string, userId: string | null = null) => {
		await audit(db, a, { action: 'sign_in_failed', entity: 'giving_batch', entityId: b.id, meta: { secondCounter: true, email: email.toLowerCase(), reason, userId } });
		error(400, 'The second counter could not be confirmed. Check the email, password and code.');
	};
	// The same throttle as sign-in: failures for this email in the last 15 minutes.
	const [recent] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from audit_log where action = 'sign_in_failed' and at > now() - interval '15 minutes' and meta->>'email' = ${email.toLowerCase()}`)).rows;
	if (recent.n >= 10) error(429, 'Too many tries. Wait 15 minutes and try again.');
	const [u] = await db.select().from(schema.user).where(sql`lower(${schema.user.email}) = ${email.toLowerCase()}`);
	const [acct] = u ? await db.select().from(schema.account).where(and(eq(schema.account.userId, u.id), eq(schema.account.providerId, 'credential'))) : [];
	const ok = acct?.password ? await verifyPassword(acct.password, password) : (await verifyPassword('$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g', password), false);
	if (!u || !u.active || !ok) return refuse('bad_credentials', u?.id ?? null);
	if (u.id === b.openedBy) return refuse('same_person', u.id);
	const roles = await db
		.select({ permissions: schema.role.permissions })
		.from(schema.userRole)
		.innerJoin(schema.role, eq(schema.role.id, schema.userRole.roleId))
		.where(eq(schema.userRole.userId, u.id));
	if (!hasGivingPermission(roles.flatMap((r) => r.permissions))) return refuse('not_a_counter', u.id);
	if (u.twoFactorEnabled) {
		const [tf] = await db.select().from(schema.twoFactor).where(eq(schema.twoFactor.userId, u.id));
		if (!tf || !code) return refuse('missing_code', u.id);
		const ctx = await getAuth().$context;
		const secret = await symmetricDecrypt({ key: ctx.secretConfig, data: tf.secret });
		if (!(await createOTP(secret, { period: 30, digits: 6 }).verify(code.replace(/\s+/g, '')))) return refuse('bad_code', u.id);
	}
	return db.transaction(async (tx) => {
		const [after] = await tx
			.update(schema.givingBatch)
			.set({ secondCounterUserId: u.id, secondCounterName: u.name, secondSignedAt: new Date(), updatedAt: new Date() })
			.where(eq(schema.givingBatch.id, b.id))
			.returning();
		await audit(tx, a, { action: 'sign_off', entity: 'giving_batch', entityId: b.id, before: { secondCounterUserId: b.secondCounterUserId }, after: { secondCounterUserId: u.id, secondCounterName: u.name } });
		return { secondCounterName: after.secondCounterName };
	});
}

export async function closeBatch(actor: Actor | null, batchId: string) {
	const a = requireAny(actor, 'giving.batch', 'giving.entry');
	return db.transaction(async (tx) => {
		const b = await loadBatch(tx, a, batchId, { work: true, open: true });
		// Lock the row so two people cannot close and change it at once.
		await tx.execute(sql`select id from giving_batch where id = ${b.id} for update`);
		const lines = (await tx.select({ method: schema.contribution.method, amountCents: schema.contribution.amountCents }).from(schema.contribution).where(and(eq(schema.contribution.batchId, b.id), isNull(schema.contribution.deletedAt))));
		const [row] = await tx.select().from(schema.setting).where(eq(schema.setting.key, 'giving'));
		const second = Boolean((row?.value as { secondCounterRequired?: boolean } | undefined)?.secondCounterRequired);
		const s = summarize(b, lines, second);
		if (s.problems.length) error(409, 'This offering cannot be closed yet. ' + s.problems.join(' '));
		const [after] = await tx.update(schema.givingBatch).set({ status: 'closed', closedBy: a.userId, closedAt: new Date(), updatedAt: new Date() }).where(eq(schema.givingBatch.id, b.id)).returning();
		await audit(tx, a, { action: 'close', entity: 'giving_batch', entityId: b.id, before: { status: 'open' }, after: { status: 'closed', cashCents: s.cashCents, checkCents: s.checkCents, totalCents: s.totalCents } });
		return after;
	});
}

export async function reopenBatch(actor: Actor | null, batchId: string, input: unknown) {
	const a = requireAny(actor, 'giving.edit');
	const { reason } = z.object({ reason: z.string().trim().min(5, 'Write the reason for reopening (at least a few words).').max(1000) }).parse(input);
	return db.transaction(async (tx) => {
		const b = await loadBatch(tx, a, batchId);
		if (b.status !== 'closed') error(409, 'This offering is already open.');
		const [after] = await tx
			.update(schema.givingBatch)
			.set({ status: 'open', closedBy: null, closedAt: null, secondCounterUserId: null, secondCounterName: null, secondSignedAt: null, reopenCount: b.reopenCount + 1, updatedAt: new Date() })
			.where(eq(schema.givingBatch.id, b.id))
			.returning();
		await audit(tx, a, { action: 'reopen', entity: 'giving_batch', entityId: b.id, before: { status: 'closed' }, after: { status: 'open' }, meta: { reason } });
		return after;
	});
}

/** Data for the deposit report: cash total and each check, for the bank deposit slip. */
export async function depositData(actor: Actor | null, batchId: string) {
	const a = requireAny(actor, 'giving.batch', 'giving.entry', 'giving.view');
	const detail = await getBatch(a, batchId);
	const checks = detail.entries
		.filter((e) => e.method === 'check')
		.map((e) => ({ checkNumber: e.checkNumber ?? '', name: e.name ?? 'Unidentified', amountCents: e.totalCents }))
		.sort((x, y) => x.checkNumber.localeCompare(y.checkNumber, undefined, { numeric: true }));
	const byFund = new Map<string, number>();
	for (const e of detail.entries) for (const g of e.gifts) byFund.set(g.fundName, (byFund.get(g.fundName) ?? 0) + g.amountCents);
	return { ...detail, checks, byFund: [...byFund].map(([fundName, cents]) => ({ fundName, cents })) };
}

