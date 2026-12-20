/**
 * Personal visit links for visitation workers without a MannaScript account.
 *
 * A visitation leader (visitation.log) makes a link for one worker and some of their assignments, until a
 * time the leader picks (11:59 pm today by default, at most 7 days). The token is random (32 bytes) and
 * only its SHA-256 is stored. The link opens one page, /v/<token>, with those stops and nothing else: name,
 * address and directions, phone, why, and the household's first names. No notes, spiritual status, giving,
 * other people or search; none of it is even read here.
 *
 * Reports sent from a link wait as pending. Nothing from a link changes church records until a leader
 * approves the report, which records the visit through the usual path (a Saved visit writes the
 * salvation record), or edits or rejects it.
 *
 * Printed visit sheets carry links too (linksForPrint): one per assignee on the sheets, reused when that
 * person already has a working link covering those stops, and one with no worker for unassigned stops,
 * whose report form asks the reporter's name. To reuse a link its token is also kept sealed (AES-GCM with
 * a key derived from AUTH_SECRET); lookups only ever use the hash.
 */
import { error } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';
import { config } from '../config';
import { isMailConfigured, sendMail } from '../mail';
import { isoDate, optDate, optText, today } from './common';
import { createVisitIn } from './visits';
import { ensureWorker } from './workers';
import { OUTCOMES } from '#lib/visitation';

const MAX_DAYS = 7;

/** The key that seals tokens for reprinting: derived from AUTH_SECRET, never stored. */
function sealKey() {
	return createHash('sha256').update('mannascript visit link token\0' + config.authSecret).digest();
}
export function sealToken(token: string) {
	const iv = randomBytes(12);
	const c = createCipheriv('aes-256-gcm', sealKey(), iv);
	const body = Buffer.concat([c.update(token, 'utf8'), c.final()]);
	return [iv, c.getAuthTag(), body].map((b) => b.toString('base64url')).join('.');
}
export function openToken(sealed: string): string | null {
	try {
		const [iv, tag, body] = sealed.split('.').map((x) => Buffer.from(x, 'base64url'));
		const d = createDecipheriv('aes-256-gcm', sealKey(), iv);
		d.setAuthTag(tag);
		return Buffer.concat([d.update(body), d.final()]).toString('utf8');
	} catch {
		return null;
	}
}

export function tokenHash(token: string) {
	return createHash('sha256').update(token).digest('hex');
}

export function linkUrl(token: string) {
	return `${(config.baseUrl || 'http://localhost:3000').replace(/\/$/, '')}/v/${token}`;
}

/** 11:59 pm today, on the server's clock (the church's time zone). */
export function endOfToday(now = new Date()) {
	const d = new Date(now);
	d.setHours(23, 59, 0, 0);
	return d;
}

/** The people a worker may be sent: assigned to them, or to a visitation team they are on. */
async function assignedTo(q: Q, workerPersonId: string) {
	const rows = await q.execute<{ id: string }>(sql`
		select p.id from person p
		where p.deleted_at is null and p.deceased_date is null and (
			p.follow_up_person_id = ${workerPersonId}
			or p.follow_up_team_id in (
				select gm.group_id from group_member gm join "group" g on g.id = gm.group_id
				where gm.person_id = ${workerPersonId} and gm.left_on is null and g.kind = 'visitation' and g.active and g.deleted_at is null))`);
	return rows.rows.map((r) => r.id);
}

/** A worker's assignments, for choosing which stops a link covers. */
export async function workerAssignments(actor: Actor | null, workerPersonId: string) {
	requireAny(actor, 'visitation.log');
	const ids = await assignedTo(db, workerPersonId);
	if (!ids.length) return [];
	const rows = await db.execute<{ id: string; name: string; household: string | null; step: string | null; due: string | null }>(sql`
		select p.id, coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as name, h.name as household, p.follow_up_step as step, p.follow_up_due as due
		from person p left join household h on h.id = p.household_id
		where p.id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})
		order by p.follow_up_due nulls last, p.last_name, p.first_name`);
	return rows.rows;
}

export const createLinkSchema = z.object({
	workerPersonId: z.string().uuid(),
	personIds: z.array(z.string().uuid()).min(1, 'Choose at least one stop.').max(50),
	/** When the link stops working. Default 11:59 pm today; at most 7 days from now. */
	expiresAt: z.coerce.date().optional()
});

export async function createVisitLink(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'visitation.log');
	const d = createLinkSchema.parse(input);
	const now = new Date();
	const expiresAt = d.expiresAt ?? endOfToday(now);
	if (expiresAt.getTime() <= now.getTime()) error(400, 'Choose a time in the future.');
	if (expiresAt.getTime() > now.getTime() + MAX_DAYS * 86_400_000) error(400, `A visit link can last at most ${MAX_DAYS} days.`);
	return db.transaction(async (tx) => {
		// Any member or attender can be sent a link; they become a visitation worker.
		await ensureWorker(tx, a, d.workerPersonId);
		const w = await tx.execute<{ id: string; name: string; email: string | null }>(sql`
			select p.id, coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as name, coalesce(p.worker_email, p.email) as email
			from person p where p.id = ${d.workerPersonId}`);
		const worker = w.rows[0];
		const allowed = new Set(await assignedTo(tx, worker.id));
		const personIds = [...new Set(d.personIds)];
		if (personIds.some((p) => !allowed.has(p))) error(400, `A visit link can only cover stops assigned to ${worker.name} or their team.`);
		const token = randomBytes(32).toString('base64url');
		const [row] = await tx.insert(schema.visitLink).values({ tokenHash: tokenHash(token), tokenEnc: sealToken(token), workerPersonId: worker.id, personIds, expiresAt, createdBy: a.userId }).returning();
		// The token itself is never logged.
		await audit(tx, a, { action: 'create', entity: 'visit_link', entityId: row.id, meta: { workerPersonId: worker.id, worker: worker.name, personIds, expiresAt } });
		const url = linkUrl(token);
		return {
			id: row.id,
			url,
			expiresAt,
			worker: { id: worker.id, name: worker.name, email: worker.email },
			qr: await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, color: { dark: '#000000', light: '#ffffff' } }),
			canEmail: Boolean(worker.email) && (await isMailConfigured())
		};
	});
}

/** Email a link the leader just made (the email is the only other place the token goes). */
export async function emailVisitLink(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'visitation.log');
	const d = z.object({ id: z.string().uuid(), url: z.string().url() }).parse(input);
	const [link] = await db.select().from(schema.visitLink).where(eq(schema.visitLink.id, d.id));
	if (!link || link.revokedAt || link.expiresAt < new Date()) error(404, 'That link is no longer active.');
	// The url must be this link's: its token hashes to the stored hash.
	const token = d.url.split('/v/')[1] ?? '';
	if (tokenHash(token) !== link.tokenHash) error(400, 'That is not this link.');
	if (!link.workerPersonId) error(400, 'This link is not for one worker.');
	const [w] = (await db.execute<{ name: string; email: string | null }>(sql`select coalesce(preferred_name, first_name) as name, coalesce(worker_email, email) as email from person where id = ${link.workerPersonId}`)).rows;
	if (!w?.email) error(400, 'This worker has no email address.');
	if (!(await isMailConfigured())) error(400, 'Email is not set up.');
	const when = link.expiresAt.toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
	const ok = await sendMail({ to: w.email, subject: 'Your visits', text: `Hello ${w.name},\n\nHere are your visits. The link works until ${when}.\n\n${d.url}\n\nDon't forward it: it opens the addresses of the people you are visiting.\n` });
	await audit(db, a, { action: 'email', entity: 'visit_link', entityId: link.id, meta: { to: w.email, sent: ok } });
	return { sent: ok };
}

/** Links that still work, for the leader's list. */
export async function listVisitLinks(actor: Actor | null) {
	requireAny(actor, 'visitation.log');
	const rows = await db.execute<{ id: string; worker: string | null; stops: number; expires_at: Date; created_at: Date; created_by: string | null; last_opened_at: Date | null; source: string }>(sql`
		select l.id, coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as worker, cardinality(l.person_ids) as stops, l.expires_at, l.created_at,
			u.name as created_by, l.last_opened_at, l.source
		from visit_link l left join person p on p.id = l.worker_person_id left join "user" u on u.id = l.created_by
		where l.revoked_at is null and l.expires_at > now()
		order by l.source, l.created_at desc`);
	return rows.rows.map((r) => ({ id: r.id, worker: r.worker ?? 'Unassigned stops', stops: r.stops, expiresAt: r.expires_at, createdAt: r.created_at, createdBy: r.created_by, lastOpenedAt: r.last_opened_at, printed: r.source === 'print' }));
}

export async function revokeVisitLink(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'visitation.log');
	if (!z.string().uuid().safeParse(id).success) error(404, 'Link not found.');
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.visitLink).where(eq(schema.visitLink.id, id));
		if (!before) error(404, 'Link not found.');
		if (before.revokedAt) return { ok: true };
		await tx.update(schema.visitLink).set({ revokedAt: new Date() }).where(eq(schema.visitLink.id, id));
		await audit(tx, a, { action: 'delete', entity: 'visit_link', entityId: id, meta: { revoked: true, workerPersonId: before.workerPersonId } });
		return { ok: true };
	});
}

// ---------------------------------------------------------------------------
// The link itself (no sign-in)
// ---------------------------------------------------------------------------

/** The audit "actor" for something done through a link: the worker by name, no user. */
const linkActor = (worker: string, ip: string | null) => ({ userId: '', name: `${worker} (visit link)`, ip });

async function liveLink(token: string) {
	if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return { link: null, known: false };
	const [link] = await db.select().from(schema.visitLink).where(eq(schema.visitLink.tokenHash, tokenHash(token)));
	if (!link) return { link: null, known: false };
	if (link.revokedAt || link.expiresAt <= new Date()) return { link: null, known: true };
	return { link, known: true };
}

export interface LinkStop {
	personId: string;
	name: string;
	householdFirstNames: string[];
	address: string[];
	phone: string | null;
	why: string;
}

/**
 * Opens a link: its worker and stops, or null when the link is unknown, expired or revoked. Writes an
 * audit row on the first open in any hour. `known` tells the rate limiter whether the token was a guess.
 */
export async function openVisitLink(token: string, ip: string | null) {
	const { link, known } = await liveLink(token);
	if (!link) return { known, view: null };
	const [w] = link.workerPersonId ? (await db.execute<{ name: string }>(sql`select coalesce(preferred_name, first_name) || ' ' || last_name as name from person where id = ${link.workerPersonId}`)).rows : [];
	if (!link.lastOpenedAt || Date.now() - link.lastOpenedAt.getTime() > 3_600_000) {
		await db.transaction(async (tx) => {
			await tx.update(schema.visitLink).set({ lastOpenedAt: new Date() }).where(eq(schema.visitLink.id, link.id));
			await audit(tx, linkActor(w?.name ?? 'Worker', ip), { action: 'open', entity: 'visit_link', entityId: link.id, meta: { workerPersonId: link.workerPersonId } });
		});
	}
	// Only these columns are read: nothing about notes, spiritual records or giving.
	const ids = link.personIds;
	const rows = ids.length
		? await db.execute<{ id: string; first_name: string; preferred_name: string | null; last_name: string; household_id: string | null; non_member_status: string | null; step: string | null; a1: string | null; a2: string | null; city: string | null; state: string | null; zip: string | null; phone: string | null; visits: number }>(sql`
			select p.id, p.first_name, p.preferred_name, p.last_name, p.household_id, p.non_member_status, p.follow_up_step as step,
				coalesce(p.address1, h.address1) as a1, case when p.address1 is not null then p.address2 else h.address2 end as a2,
				case when p.address1 is not null then p.city else h.city end as city, case when p.address1 is not null then p.state else h.state end as state,
				case when p.address1 is not null then p.postal_code else h.postal_code end as zip,
				coalesce(p.mobile_phone, h.home_phone) as phone,
				(select count(*)::int from visit v where v.deleted_at is null and (v.person_id = p.id or (v.person_id is null and v.household_id = p.household_id))) as visits
			from person p left join household h on h.id = p.household_id
			where p.id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}) and p.deleted_at is null and p.deceased_date is null`)
		: { rows: [] };
	const hh = [...new Set(rows.rows.map((r) => r.household_id).filter((x): x is string => Boolean(x)))];
	const firsts = hh.length
		? await db.execute<{ household_id: string; first: string }>(sql`
			select household_id, coalesce(preferred_name, first_name) as first from person
			where household_id in (${sql.join(hh.map((i) => sql`${i}::uuid`), sql`, `)}) and deleted_at is null and deceased_date is null
			order by case household_role when 'head' then 0 when 'spouse' then 1 else 2 end, birth_date nulls last`)
		: { rows: [] };
	const order = new Map(ids.map((id, i) => [id, i]));
	const stops: LinkStop[] = rows.rows
		.sort((x, y) => (order.get(x.id) ?? 0) - (order.get(y.id) ?? 0))
		.map((r) => {
			const cityLine = [r.city, [r.state, r.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
			const base = r.visits === 0 ? 'First visit' : 'Follow-up visit';
			return {
				personId: r.id,
				name: `${r.preferred_name ?? r.first_name} ${r.last_name}`,
				householdFirstNames: r.household_id ? firsts.rows.filter((f) => f.household_id === r.household_id).map((f) => f.first) : [],
				address: [r.a1, r.a2, cityLine || null].filter((x): x is string => Boolean(x)),
				phone: r.phone,
				why: r.step ? `${base}: ${r.step}` : base
			};
		});
	const reported = await db.select({ personId: schema.visitReport.personId }).from(schema.visitReport).where(eq(schema.visitReport.linkId, link.id));
	return { known, view: { linkId: link.id, worker: w?.name ?? null, workerPersonId: link.workerPersonId, expiresAt: link.expiresAt, stops, reported: [...new Set(reported.map((r) => r.personId))] } };
}

export const linkReportSchema = z.object({
	personId: z.string().uuid(),
	visitDate: isoDate.optional(),
	outcomes: z.array(z.enum(OUTCOMES)).min(1, 'Tick at least one outcome.').max(OUTCOMES.length),
	/** Others who went with the worker, by name. */
	others: optText(200),
	note: optText(4000),
	nextStep: optText(300),
	nextStepDue: optDate,
	/** Saved: who led them to the Lord (defaults to the worker). */
	ledBy: optText(120),
	/** On a link with nobody assigned (printed for unassigned stops): who is reporting. */
	reporterName: optText(120)
});

/** A report from a link: stored as pending. Changes nothing else until a leader approves it. */
export async function submitLinkReport(token: string, input: unknown, ip: string | null) {
	const { link } = await liveLink(token);
	if (!link) error(410, 'This link has expired. Ask your visitation leader for a new one.');
	const d = linkReportSchema.parse(input);
	if (!link.personIds.includes(d.personId)) error(403, 'That person is not on this link.');
	if (!link.workerPersonId && (d.reporterName ?? '').trim().length < 2) error(400, 'Give your name.');
	const [w] = link.workerPersonId ? (await db.execute<{ name: string }>(sql`select coalesce(preferred_name, first_name) || ' ' || last_name as name from person where id = ${link.workerPersonId}`)).rows : [];
	const who = w?.name ?? d.reporterName ?? 'Worker';
	return db.transaction(async (tx) => {
		const { reporterName, ...rest } = d;
		const report = { ...rest, visitDate: d.visitDate ?? today() };
		const [row] = await tx.insert(schema.visitReport).values({ linkId: link.id, personId: d.personId, workerPersonId: link.workerPersonId, reporterName: link.workerPersonId ? null : (reporterName ?? null), report }).returning();
		await audit(tx, linkActor(who, ip), { action: 'create', entity: 'visit_report', entityId: row.id, after: row, meta: { linkId: link.id, personId: d.personId } });
		return { id: row.id, status: row.status };
	});
}

// ---------------------------------------------------------------------------
// Visit reports to review (visitation leaders)
// ---------------------------------------------------------------------------

export async function listVisitReports(actor: Actor | null, status: 'pending' | 'approved' | 'rejected' = 'pending') {
	requireAny(actor, 'visitation.log');
	const rows = await db.execute<{ id: string; person_id: string; person: string; worker: string; report: z.infer<typeof linkReportSchema> & { visitDate: string }; status: string; submitted_at: Date; visit_id: string | null; reject_reason: string | null }>(sql`
		select r.id, r.person_id, coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as person,
			coalesce(coalesce(w.preferred_name, w.first_name) || ' ' || w.last_name, r.reporter_name, 'Someone') as worker, r.report, r.status, r.submitted_at, r.visit_id, r.reject_reason
		from visit_report r join person p on p.id = r.person_id left join person w on w.id = r.worker_person_id
		where r.status = ${status}
		order by r.submitted_at ${status === 'pending' ? sql`asc` : sql`desc`}
		limit 200`);
	return rows.rows.map((r) => ({ id: r.id, personId: r.person_id, person: r.person, worker: r.worker, report: r.report, status: r.status, submittedAt: r.submitted_at, visitId: r.visit_id, rejectReason: r.reject_reason }));
}

export async function pendingReportCount() {
	const [{ n }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from visit_report where status = 'pending'`)).rows;
	return n;
}

async function loadPending(q: Q, id: string) {
	if (!z.string().uuid().safeParse(id).success) error(404, 'Report not found.');
	const [r] = await q.select().from(schema.visitReport).where(eq(schema.visitReport.id, id));
	if (!r) error(404, 'Report not found.');
	if (r.status !== 'pending') error(409, `This report was already ${r.status}.`);
	return r;
}

/**
 * Approve a report (optionally with the leader's edits): records the visit as the approving user, with
 * the worker as who went, through the same path as Record a visit. A next step stays with the worker.
 */
export async function approveVisitReport(actor: Actor | null, id: string, input: unknown = {}) {
	const a = requireAny(actor, 'visitation.log');
	const edits = linkReportSchema.omit({ personId: true }).partial().parse(input ?? {});
	return db.transaction(async (tx) => {
		const r = await loadPending(tx, id);
		const rep = { ...(r.report as z.infer<typeof linkReportSchema> & { visitDate: string }), ...edits };
		const others = (rep.others ?? '').split(/,| and /).map((s) => s.trim()).filter(Boolean);
		const { visit, salvation } = await createVisitIn(tx, a, {
			personId: r.personId,
			visitDate: rep.visitDate,
			outcomes: rep.outcomes,
			// Who went: the link's worker, or the name given on a link printed for unassigned stops.
			workers: [r.workerPersonId ? { personId: r.workerPersonId } : { name: r.reporterName ?? 'Someone' }, ...others.map((name) => ({ name }))],
			note: rep.note,
			nextStep: rep.nextStep,
			nextStepDue: rep.nextStepDue,
			assignee: rep.nextStep && r.workerPersonId ? `person:${r.workerPersonId}` : '',
			source: 'visitation_night',
			ledBy: rep.ledBy
		});
		const [after] = await tx.update(schema.visitReport).set({ status: 'approved', reviewedBy: a.userId, reviewedAt: new Date(), visitId: visit.id, report: rep }).where(eq(schema.visitReport.id, id)).returning();
		await audit(tx, a, { action: 'update', entity: 'visit_report', entityId: id, before: r, after, meta: { approved: true, visitId: visit.id, edited: Object.keys(edits).length > 0 } });
		return { report: after, visit, salvation };
	});
}

export async function rejectVisitReport(actor: Actor | null, id: string, input: unknown = {}) {
	const a = requireAny(actor, 'visitation.log');
	const { reason } = z.object({ reason: optText(500) }).parse(input ?? {});
	return db.transaction(async (tx) => {
		const r = await loadPending(tx, id);
		const [after] = await tx.update(schema.visitReport).set({ status: 'rejected', reviewedBy: a.userId, reviewedAt: new Date(), rejectReason: reason ?? null }).where(eq(schema.visitReport.id, id)).returning();
		await audit(tx, a, { action: 'update', entity: 'visit_report', entityId: id, before: r, after, meta: { rejected: true } });
		return after;
	});
}

/**
 * A link the leader just made, for printing its stops on visit sheets with the link in the QR code. The
 * url must be this link's own (its token hashes to the stored hash), and the link must still work.
 */
export async function linkForPrint(actor: Actor | null, input: unknown) {
	requireAny(actor, 'visitation.log');
	const d = z.object({ linkId: z.string().uuid(), url: z.string().url() }).parse(input);
	const [link] = await db.select().from(schema.visitLink).where(eq(schema.visitLink.id, d.linkId));
	if (!link || link.revokedAt || link.expiresAt <= new Date()) error(404, 'That link is no longer active.');
	if (tokenHash(d.url.split('/v/')[1] ?? '') !== link.tokenHash) error(400, 'That is not this link.');
	return { id: link.id, url: d.url, personIds: link.personIds, expiresAt: link.expiresAt };
}

// ---------------------------------------------------------------------------
// Links for printed visit sheets
// ---------------------------------------------------------------------------

/** Who a stop's sheet goes to: its assigned person, a team's leader standing in for the team, or nobody. */
async function sheetAssignees(q: Q, personIds: string[]) {
	if (!personIds.length) return new Map<string, string | null>();
	const rows = await q.execute<{ id: string; worker: string | null }>(sql`
		select p.id, coalesce(p.follow_up_person_id,
			(select gm.person_id from group_member gm where gm.group_id = p.follow_up_team_id and gm.left_on is null and gm.person_id is not null
				order by case gm.role when 'leader' then 0 when 'assistant' then 1 else 2 end, gm.created_at limit 1)) as worker
		from person p where p.id in (${sql.join(personIds.map((i) => sql`${i}::uuid`), sql`, `)})`);
	return new Map(rows.rows.map((r) => [r.id, r.worker]));
}

export const printLinksSchema = z.object({
	/** When the sheets' QR codes stop working. Default 11:59 pm tonight; at most 7 days from now. */
	expiresAt: z.coerce.date().optional()
});

/**
 * The visit links for a print of visit sheets: one per assignee (reusing their working link when it
 * already covers those stops and lasts long enough), and one with no worker for unassigned stops. Returns
 * each stop's link url and when it stops working. Needs visitation.log, as making a link does.
 */
export async function linksForPrint(actor: Actor | null, personIds: string[], input: unknown = {}) {
	const a = requireAny(actor, 'visitation.log');
	const d = printLinksSchema.parse(input ?? {});
	const now = new Date();
	const expiresAt = d.expiresAt ?? endOfToday(now);
	if (expiresAt.getTime() <= now.getTime()) error(400, 'Choose a time in the future for the QR codes.');
	if (expiresAt.getTime() > now.getTime() + MAX_DAYS * 86_400_000) error(400, `QR codes can work for at most ${MAX_DAYS} days.`);
	return db.transaction(async (tx) => {
		const who = await sheetAssignees(tx, personIds);
		const groups = new Map<string, { worker: string | null; ids: string[] }>();
		for (const id of personIds) {
			const w = who.get(id) ?? null;
			const k = w ?? 'none';
			if (!groups.has(k)) groups.set(k, { worker: w, ids: [] });
			groups.get(k)!.ids.push(id);
		}
		const out = new Map<string, { url: string; expiresAt: Date; linkId: string }>();
		for (const g of groups.values()) {
			const ids = [...new Set(g.ids)];
			// Reuse a working link for the same worker (or the same unassigned stops) that covers these stops.
			const candidates = await tx
				.select()
				.from(schema.visitLink)
				.where(sql`${schema.visitLink.revokedAt} is null and ${schema.visitLink.expiresAt} >= ${expiresAt} and ${schema.visitLink.tokenEnc} is not null
					and ${g.worker ? sql`${schema.visitLink.workerPersonId} = ${g.worker}` : sql`${schema.visitLink.workerPersonId} is null`}
					and ${schema.visitLink.personIds} @> ${sql`array[${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}]`}`)
				.orderBy(schema.visitLink.expiresAt);
			let link = candidates.map((c) => ({ c, token: openToken(c.tokenEnc!) })).find((x) => x.token);
			if (!link) {
				if (g.worker) await ensureWorker(tx, a, g.worker);
				const token = randomBytes(32).toString('base64url');
				const [row] = await tx.insert(schema.visitLink).values({ tokenHash: tokenHash(token), tokenEnc: sealToken(token), workerPersonId: g.worker, source: 'print', personIds: ids, expiresAt, createdBy: a.userId }).returning();
				await audit(tx, a, { action: 'create', entity: 'visit_link', entityId: row.id, meta: { workerPersonId: g.worker, personIds: ids, expiresAt, printed: true } });
				link = { c: row, token };
			}
			for (const id of ids) out.set(id, { url: linkUrl(link.token!), expiresAt: link.c.expiresAt, linkId: link.c.id });
		}
		return out;
	});
}

