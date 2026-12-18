/**
 * Year-end (and optional year-to-date quarterly) contribution statements.
 *
 * Each statement meets the written acknowledgment rules of IRC 170(f)(8) and IRS Publication 1771: the
 * church's name, the date and amount of each cash gift, a description (no value) of each noncash gift,
 * and either the statement that no goods or services were provided other than intangible religious
 * benefits, or a description and good-faith estimate of any that were. Non-deductible funds stay off.
 *
 * A run stores a snapshot of every statement as issued, so a statement can be reprinted exactly as it
 * went out, even after later corrections.
 */
import { error } from '@sveltejs/kit';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { can, requireAny, type Actor } from '../actor';
import { isMailConfigured, sendMailDetailed } from '../mail';
import { getChurch, type ChurchSettings } from './settings';
import { COUNTED, envelopeOn, unitMailing } from './giving';
import { today } from './common';
import { benefitStatus } from '$lib/givingRules';

// ---------------------------------------------------------------------------
// Settings: the wording on every statement
// ---------------------------------------------------------------------------

export const DEFAULT_ACKNOWLEDGMENT = 'No goods or services were provided in exchange for these contributions other than intangible religious benefits.';

export const statementSettingsSchema = z.object({
	message: z.string().trim().max(1000).default('Thank you for your faithful giving to the Lord’s work. This statement lists your contributions for the period shown. Please keep it with your tax records.'),
	acknowledgment: z.string().trim().min(20, 'Keep the acknowledgment: the IRS requires it on every statement.').max(1000).default(DEFAULT_ACKNOWLEDGMENT),
	signerName: z.string().trim().max(120).default(''),
	signerTitle: z.string().trim().max(120).default('Treasurer')
});
export type StatementSettings = z.infer<typeof statementSettingsSchema>;

async function readSettings(q: Q = db): Promise<StatementSettings> {
	const [row] = await q.select().from(schema.setting).where(eq(schema.setting.key, 'statements'));
	return statementSettingsSchema.parse(row?.value ?? {});
}

export async function getStatementSettings(actor: Actor | null) {
	requireAny(actor, 'giving.view');
	return { ...(await readSettings()), defaultAcknowledgment: DEFAULT_ACKNOWLEDGMENT };
}

export async function updateStatementSettings(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'giving.edit');
	const before = await readSettings();
	const after = statementSettingsSchema.parse({ ...before, ...(input as object) });
	await db.transaction(async (tx) => {
		await tx.insert(schema.setting).values({ key: 'statements', value: after }).onConflictDoUpdate({ target: schema.setting.key, set: { value: after, updatedAt: sql`now()` } });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'statements', before, after });
	});
	return after;
}

// ---------------------------------------------------------------------------
// Periods and the January 31 target
// ---------------------------------------------------------------------------

export const PERIODS = ['year', 'q1', 'q2', 'q3'] as const;
const PERIOD_END: Record<(typeof PERIODS)[number], string> = { q1: '03-31', q2: '06-30', q3: '09-30', year: '12-31' };

export const runSchema = z.object({ year: z.number().int().min(2000).max(2100), period: z.enum(PERIODS).default('year') });

function longDate(d: string) {
	return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
function shortDate(d: string) {
	return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

export function periodFor(year: number, period: (typeof PERIODS)[number]) {
	const start = `${year}-01-01`;
	const end = `${year}-${PERIOD_END[period]}`;
	const text = period === 'year' ? `January 1 to December 31, ${year}` : `January 1 to ${longDate(end).replace(`, ${year}`, '')}, ${year} (year to date)`;
	return { start, end, text };
}

function daysBetween(a: string, b: string) {
	return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);
}

/** The statements page header: the January 31 mailing target, open offerings, and how many units will get one. */
export async function statementsOverview(actor: Actor | null, year?: number) {
	const a = requireAny(actor, 'giving.view');
	const now = today();
	// In January the statements to mail are last year's.
	const y = year ?? (now.slice(5, 7) === '01' ? Number(now.slice(0, 4)) - 1 : Number(now.slice(0, 4)));
	const target = `${y + 1}-01-31`;
	const [open] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from giving_batch where status = 'open' and extract(year from batch_date) = ${y}`)).rows;
	const [units] = (await db.execute<{ n: number }>(sql`
		select count(distinct c.giving_unit_id)::int as n from contribution c join fund f on f.id = c.fund_id join giving_unit gu on gu.id = c.giving_unit_id
		where ${COUNTED} and f.deductible and gu.deleted_at is null and extract(year from c.gift_date) = ${y}`)).rows;
	return {
		year: y,
		targetDate: target,
		daysLeft: daysBetween(now, target),
		openOfferings: open.n,
		unitsWithGifts: units.n,
		mailConfigured: await isMailConfigured(),
		canRun: can(a, 'giving.edit')
	};
}

// ---------------------------------------------------------------------------
// Building statements
// ---------------------------------------------------------------------------

export interface StatementData {
	name: string;
	address: string[];
	envelope: string | null;
	periodText: string;
	gifts: { date: string; dateText: string; fund: string; method: string; checkNumber: string | null; amountCents: number }[];
	benefits: { date: string; dateText: string; fund: string; amountCents: number; description: string; valueCents: number; deductibleCents: number }[];
	noncash: { date: string; dateText: string; fund: string; description: string }[];
	byFund: { fund: string; cents: number }[];
	totalCents: number;
	deductibleCents: number;
}

type Row = { id: string; giving_unit_id: string; gift_date: string; fund: string; sort_order: number; amount_cents: string; method: string; check_number: string | null; noncash_description: string | null; benefit_description: string | null; benefit_value_cents: string | null; benefit_token: boolean };

async function build(q: Q, start: string, end: string, periodText: string, unitId?: string) {
	const rows = await q.execute<Row>(sql`
		select c.id, c.giving_unit_id, c.gift_date, f.name as fund, f.sort_order, c.amount_cents, c.method, c.check_number, c.noncash_description,
			c.benefit_description, c.benefit_value_cents, c.benefit_token
		from contribution c join fund f on f.id = c.fund_id join giving_unit gu on gu.id = c.giving_unit_id
		where ${COUNTED} and f.deductible and gu.deleted_at is null and c.gift_date between ${start} and ${end}
			${unitId ? sql`and c.giving_unit_id = ${unitId}` : sql``}
		order by c.gift_date, f.sort_order, f.name, c.created_at`);
	const byUnit = new Map<string, Row[]>();
	for (const r of rows.rows) byUnit.set(r.giving_unit_id, [...(byUnit.get(r.giving_unit_id) ?? []), r]);
	const units = byUnit.size ? await q.select().from(schema.givingUnit).where(inArray(schema.givingUnit.id, [...byUnit.keys()])) : [];
	const out: { unitId: string; email: string | null; data: StatementData }[] = [];
	for (const u of units.sort((x, y) => x.name.localeCompare(y.name))) {
		const mailing = await unitMailing(q, u);
		const d: StatementData = { name: u.name, address: mailing.lines, envelope: await envelopeOn(q, u.id, end), periodText, gifts: [], benefits: [], noncash: [], byFund: [], totalCents: 0, deductibleCents: 0 };
		const funds = new Map<string, number>();
		for (const r of byUnit.get(u.id)!) {
			const amount = Number(r.amount_cents);
			if (r.method === 'noncash') {
				d.noncash.push({ date: r.gift_date, dateText: shortDate(r.gift_date), fund: r.fund, description: r.noncash_description ?? 'Noncash gift' });
				continue;
			}
			funds.set(r.fund, (funds.get(r.fund) ?? 0) + amount);
			d.totalCents += amount;
			const status = r.benefit_description ? benefitStatus(amount, Number(r.benefit_value_cents ?? 0), r.benefit_token, r.gift_date) : null;
			if (status && !status.insubstantial) {
				d.benefits.push({ date: r.gift_date, dateText: shortDate(r.gift_date), fund: r.fund, amountCents: amount, description: r.benefit_description!, valueCents: Number(r.benefit_value_cents), deductibleCents: status.deductibleCents });
				d.deductibleCents += status.deductibleCents;
			} else {
				d.gifts.push({ date: r.gift_date, dateText: shortDate(r.gift_date), fund: r.fund, method: r.method, checkNumber: r.check_number, amountCents: amount });
				d.deductibleCents += amount;
			}
		}
		d.byFund = [...funds].map(([fund, cents]) => ({ fund, cents }));
		out.push({ unitId: u.id, email: mailing.email, data: d });
	}
	return out;
}

interface RunSettings extends StatementSettings {
	church: ChurchSettings;
	periodText: string;
	issuedText: string;
}

async function renderStatements(settings: RunSettings, statements: StatementData[], preview = false) {
	const { renderTypst } = await import('./pdf');
	return renderTypst('statement.typ', { settings, statements, preview });
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

export async function createRun(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'giving.edit');
	const { year, period } = runSchema.parse(input);
	const p = periodFor(year, period);
	const settings: RunSettings = { ...(await readSettings()), church: await getChurch(), periodText: p.text, issuedText: longDate(today()) };
	return db.transaction(async (tx) => {
		const built = await build(tx, p.start, p.end, p.text);
		if (!built.length) error(409, `No deductible gifts are recorded for ${p.text}.`);
		const [run] = await tx.insert(schema.statementRun).values({ year, periodStart: p.start, periodEnd: p.end, settings, statementCount: built.length, createdBy: a.userId }).returning();
		for (let i = 0; i < built.length; i += 200) {
			await tx.insert(schema.statement).values(built.slice(i, i + 200).map((b) => ({ runId: run.id, givingUnitId: b.unitId, name: b.data.name, email: b.email, data: b.data, totalCents: b.data.totalCents })));
		}
		const [open] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from giving_batch where status = 'open' and batch_date between ${p.start} and ${p.end}`)).rows;
		await audit(tx, a, { action: 'create', entity: 'statement_run', entityId: run.id, after: { year, period, periodStart: p.start, periodEnd: p.end, statements: built.length, withEmail: built.filter((b) => b.email).length, openOfferings: open.n } });
		return { ...run, openOfferings: open.n };
	});
}

export async function listRuns(actor: Actor | null) {
	requireAny(actor, 'giving.view');
	const rows = await db.execute<Record<string, unknown>>(sql`
		select r.id, r.year, r.period_start, r.period_end, r.statement_count, r.created_at, r.email_started_at, r.email_finished_at, u.name as created_by_name,
			(select count(*)::int from statement s where s.run_id = r.id and s.email is not null) as with_email,
			(select count(*)::int from statement s where s.run_id = r.id and s.emailed_at is not null) as emailed,
			(select count(*)::int from statement s where s.run_id = r.id and s.email_error is not null and s.emailed_at is null) as failed,
			(select coalesce(sum(s.total_cents), 0) from statement s where s.run_id = r.id) as total_cents
		from statement_run r left join "user" u on u.id = r.created_by
		order by r.created_at desc limit 100`);
	return rows.rows.map(runRow);
}

function runRow(r: Record<string, unknown>) {
	return {
		id: r.id as string,
		year: r.year as number,
		periodStart: r.period_start as string,
		periodEnd: r.period_end as string,
		statementCount: r.statement_count as number,
		createdAt: r.created_at as string,
		createdByName: (r.created_by_name as string) ?? '',
		emailStartedAt: (r.email_started_at as string) ?? null,
		emailFinishedAt: (r.email_finished_at as string) ?? null,
		sending: Boolean(r.email_started_at && !r.email_finished_at),
		withEmail: r.with_email as number,
		emailed: r.emailed as number,
		failed: r.failed as number,
		totalCents: Number(r.total_cents)
	};
}

async function loadRun(id: string) {
	if (!z.string().uuid().safeParse(id).success) error(404, 'Statement run not found.');
	const [run] = await db.select().from(schema.statementRun).where(eq(schema.statementRun.id, id));
	if (!run) error(404, 'Statement run not found.');
	return run;
}

export async function getRun(actor: Actor | null, id: string) {
	requireAny(actor, 'giving.view');
	await loadRun(id);
	const [r] = (await db.execute<Record<string, unknown>>(sql`
		select r.id, r.year, r.period_start, r.period_end, r.statement_count, r.created_at, r.email_started_at, r.email_finished_at, u.name as created_by_name,
			(select count(*)::int from statement s where s.run_id = r.id and s.email is not null) as with_email,
			(select count(*)::int from statement s where s.run_id = r.id and s.emailed_at is not null) as emailed,
			(select count(*)::int from statement s where s.run_id = r.id and s.email_error is not null and s.emailed_at is null) as failed,
			(select coalesce(sum(s.total_cents), 0) from statement s where s.run_id = r.id) as total_cents
		from statement_run r left join "user" u on u.id = r.created_by where r.id = ${id}`)).rows;
	const statements = await db
		.select({ id: schema.statement.id, givingUnitId: schema.statement.givingUnitId, name: schema.statement.name, email: schema.statement.email, totalCents: schema.statement.totalCents, data: schema.statement.data, emailedAt: schema.statement.emailedAt, emailError: schema.statement.emailError })
		.from(schema.statement)
		.where(eq(schema.statement.runId, id))
		.orderBy(schema.statement.name);
	return {
		run: runRow(r),
		statements: statements.map((s) => {
			const d = s.data as StatementData;
			return { id: s.id, givingUnitId: s.givingUnitId, name: s.name, email: s.email, totalCents: s.totalCents, deductibleCents: d.deductibleCents, noncash: d.noncash.length, benefits: d.benefits.length, emailedAt: s.emailedAt, emailError: s.emailError };
		})
	};
}

/** One PDF with every statement in the run, for printing and mailing. */
export async function runPdf(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'giving.view');
	const run = await loadRun(id);
	const rows = await db.select().from(schema.statement).where(eq(schema.statement.runId, id)).orderBy(schema.statement.name);
	const pdf = await renderStatements(run.settings as RunSettings, rows.map((r) => r.data as StatementData));
	await audit(db, a, { action: 'pdf', entity: 'pdf', entityId: 'statements', meta: { runId: id, statements: rows.length } });
	return { pdf, fileName: `statements-${run.year}${run.periodEnd.endsWith('12-31') ? '' : '-through-' + run.periodEnd}.pdf` };
}

async function loadStatement(id: string) {
	if (!z.string().uuid().safeParse(id).success) error(404, 'Statement not found.');
	const [s] = await db.select().from(schema.statement).where(eq(schema.statement.id, id));
	if (!s) error(404, 'Statement not found.');
	const [run] = await db.select().from(schema.statementRun).where(eq(schema.statementRun.id, s.runId));
	return { s, run };
}

function fileNameFor(name: string, run: { year: number }) {
	return `statement-${run.year}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.pdf`;
}

/** One unit's statement, reprinted exactly as issued. */
export async function statementPdf(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'giving.view');
	const { s, run } = await loadStatement(id);
	const pdf = await renderStatements(run.settings as RunSettings, [s.data as StatementData]);
	await audit(db, a, { action: 'pdf', entity: 'pdf', entityId: 'statement', meta: { statementId: id, runId: run.id, givingUnitId: s.givingUnitId } });
	return { pdf, fileName: fileNameFor(s.name, run) };
}

/** A preview for one unit from the gifts as they stand now, marked as a preview. Nothing is issued. */
export async function previewPdf(actor: Actor | null, unitId: string, year: number) {
	const a = requireAny(actor, 'giving.view');
	if (!Number.isInteger(year)) error(400, 'Pick a year.');
	const [u] = await db.select().from(schema.givingUnit).where(and(eq(schema.givingUnit.id, unitId), isNull(schema.givingUnit.deletedAt)));
	if (!u) error(404, 'Giving unit not found.');
	const p = periodFor(year, 'year');
	const built = await build(db, p.start, p.end, p.text, unitId);
	if (!built.length) error(409, `No deductible gifts are recorded for ${u.name} in ${year}.`);
	const settings: RunSettings = { ...(await readSettings()), church: await getChurch(), periodText: p.text, issuedText: longDate(today()) };
	const pdf = await renderStatements(settings, [built[0].data], true);
	await audit(db, a, { action: 'pdf', entity: 'pdf', entityId: 'statement_preview', meta: { givingUnitId: unitId, year } });
	return { pdf, fileName: fileNameFor(u.name, { year }).replace('.pdf', '-preview.pdf') };
}

/** Statements already issued to a unit, newest first. */
export async function unitStatements(actor: Actor | null, unitId: string) {
	requireAny(actor, 'giving.view');
	const rows = await db
		.select({ id: schema.statement.id, year: schema.statementRun.year, periodEnd: schema.statementRun.periodEnd, issuedAt: schema.statementRun.createdAt, totalCents: schema.statement.totalCents, emailedAt: schema.statement.emailedAt })
		.from(schema.statement)
		.innerJoin(schema.statementRun, eq(schema.statementRun.id, schema.statement.runId))
		.where(eq(schema.statement.givingUnitId, unitId))
		.orderBy(desc(schema.statementRun.createdAt));
	return rows;
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

/**
 * Emails each statement in the run that has an address and has not been sent yet. Sending runs in the
 * background; the run page shows progress. Pressing Email again sends only what is left.
 */
export async function emailRun(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'giving.edit');
	const run = await loadRun(id);
	if (!(await isMailConfigured())) error(409, 'Set up email first (Administration → Settings → Email).');
	if (run.emailStartedAt && !run.emailFinishedAt && Date.now() - new Date(run.emailStartedAt).getTime() < 30 * 60_000) error(409, 'These statements are being emailed now.');
	const [{ n }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from statement where run_id = ${id} and email is not null and emailed_at is null`)).rows;
	if (n === 0) error(409, 'Every statement with an email address has been sent.');
	await db.transaction(async (tx) => {
		await tx.update(schema.statementRun).set({ emailStartedAt: new Date(), emailFinishedAt: null }).where(eq(schema.statementRun.id, id));
		await audit(tx, a, { action: 'email', entity: 'statement_run', entityId: id, meta: { toSend: n } });
	});
	void sendRunEmails(id).catch((e) => console.error('[statements] email run failed:', (e as Error).message));
	return { queued: n };
}

export async function sendRunEmails(id: string) {
	const run = await loadRun(id);
	const settings = run.settings as RunSettings;
	const pending = await db.select().from(schema.statement).where(and(eq(schema.statement.runId, id), sql`${schema.statement.email} is not null`, isNull(schema.statement.emailedAt))).orderBy(schema.statement.name);
	try {
		for (const s of pending) {
			try {
				const pdf = await renderStatements(settings, [s.data as StatementData]);
				const year = run.periodEnd.endsWith('12-31') ? String(run.year) : `${run.year} (year to date)`;
				const r = await sendMailDetailed({
					to: s.email!,
					subject: `Your giving statement for ${year} from ${settings.church.name}`,
					text: `${s.name},\n\n${settings.message}\n\nYour statement for ${settings.periodText} is attached as a PDF.\n\n${settings.signerName ? settings.signerName + '\n' : ''}${settings.signerTitle ? settings.signerTitle + ', ' : ''}${settings.church.name}\n`,
					attachments: [{ filename: fileNameFor(s.name, run), content: pdf, contentType: 'application/pdf' }]
				});
				await db.update(schema.statement).set(r.ok ? { emailedAt: new Date(), emailError: null } : { emailError: r.error ?? 'Not sent.' }).where(eq(schema.statement.id, s.id));
			} catch (e) {
				await db.update(schema.statement).set({ emailError: (e as Error).message.slice(0, 500) }).where(eq(schema.statement.id, s.id));
			}
		}
	} finally {
		await db.update(schema.statementRun).set({ emailFinishedAt: new Date() }).where(eq(schema.statementRun.id, id));
	}
}
