/**
 * Passes: ushers and teachers record counts and class reports from their own phone, with no user account.
 *
 * A person signs a phone in once with a single-use, 15-minute link sent to the email on their church
 * record (or shown as a QR code by an administrator, in person). The phone then holds a device token in
 * an httpOnly cookie scoped to /pass. Only SHA-256 hashes of link and device tokens are stored (the same
 * hashing as visit links), and neither is ever written to the audit log.
 *
 * What a pass can do comes from the person's jobs, checked live on every request: usher (person.usher)
 * gives the head count form; teacher, helper or current substitute of an active class gives that class.
 * The person must still be a living member or attender. Jobs only work inside the service-hours window.
 * A pass opens nothing else in MannaScript: no API, no MCP, no person pages.
 *
 * Writes made with a pass are audited with passActor() as the actor (its name reads
 * "Sarah Exampleton (pass, iPhone, Safari)") and passMeta() as meta: { source: 'pass', personId,
 * passDeviceId, device }, plus classId for class writes. Settings › Passes reads those to flag unusual use.
 */
import { error, redirect, type Cookies, type RequestEvent } from '@sveltejs/kit';
import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';
import { config } from '../config';
import { isMailConfigured, sendMail } from '../mail';
import { tokenHash } from '../services/visitLinks';
import { isAssignableSql } from '../services/workers';
import { getChurch } from '../services/settings';
import { DEFAULT_WINDOW, deviceLabel, passWindow, type PassWindow, type WindowSettings } from './pure';

export { revokePassesIfGone } from './revoke';
export type { PassWindow } from './pure';

export const PASS_COOKIE = 'ms_pass';
export const LOGIN_MINUTES = 15;
const DEVICE_DAYS = 365;
export const MAX_DEVICES = 2;
const EMAILS_PER_ADDRESS_HOUR = 3;
const EMAILS_PER_IP_HOUR = 10;
const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

const newToken = () => randomBytes(32).toString('base64url');
const deviceExpiry = (from = Date.now()) => new Date(from + DEVICE_DAYS * 86_400_000);

export function passLinkUrl(token: string) {
	return `${(config.baseUrl || 'http://localhost:3000').replace(/\/$/, '')}/pass/in/${token}`;
}
export function passHomeUrl() {
	return `${(config.baseUrl || 'http://localhost:3000').replace(/\/$/, '')}/pass`;
}

// ---------------------------------------------------------------------------
// The service-hours window (a church setting)
// ---------------------------------------------------------------------------

export const passSettingsSchema = z.object({
	minutesBefore: z.coerce.number().int().min(0, 'Use 0 to 720 minutes.').max(720, 'Use 0 to 720 minutes.'),
	minutesAfter: z.coerce.number().int().min(0, 'Use 0 to 720 minutes.').max(720, 'Use 0 to 720 minutes.')
});

export async function getPassSettings(): Promise<WindowSettings> {
	const [row] = await db.select().from(schema.setting).where(eq(schema.setting.key, 'passes'));
	const parsed = passSettingsSchema.safeParse(row?.value ?? {});
	return parsed.success ? parsed.data : { ...DEFAULT_WINDOW };
}

export async function updatePassSettings(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const after = passSettingsSchema.parse(input);
	const before = await getPassSettings();
	await db.transaction(async (tx) => {
		await tx.insert(schema.setting).values({ key: 'passes', value: after }).onConflictDoUpdate({ target: schema.setting.key, set: { value: after, updatedAt: sql`now()` } });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'passes', before, after });
	});
	return after;
}

/** Whether passes work right now, from the active services and the window setting. */
export async function currentWindow(now = new Date()): Promise<PassWindow> {
	const services = await db.select({ name: schema.service.name, weekday: schema.service.weekday, time: schema.service.time, active: schema.service.active }).from(schema.service);
	return passWindow(now, services, await getPassSettings());
}

// ---------------------------------------------------------------------------
// Who may hold a pass, and what it does
// ---------------------------------------------------------------------------

export interface PassJobs {
	usher: boolean;
	classes: { id: string; name: string }[];
}
export interface PassPerson {
	id: string;
	name: string;
	firstName: string;
	email: string | null;
}

/**
 * The person (when still a living, non-deleted member or attender) and their jobs today. A substitute
 * counts from joinedOn through leftOn; a teacher or helper until the day they leave.
 */
export async function personAndJobs(q: Q, personId: string): Promise<{ person: PassPerson; jobs: PassJobs } | null> {
	const p = await q.execute<{ id: string; name: string; first: string; email: string | null; usher: boolean }>(sql`
		select p.id, coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as name, coalesce(p.preferred_name, p.first_name) as first,
			nullif(trim(p.email), '') as email, p.usher
		from person p where p.id = ${personId} and ${isAssignableSql()}`);
	const r = p.rows[0];
	if (!r) return null;
	const classes = await q.execute<{ id: string; name: string }>(sql`
		select distinct g.id, g.name from "group" g join group_member gm on gm.group_id = g.id
		where gm.person_id = ${personId} and g.kind = 'class' and g.active and g.deleted_at is null
			and gm.role in ('leader', 'assistant')
			and (gm.joined_on is null or gm.joined_on <= current_date)
			and (gm.left_on is null or gm.left_on > current_date or (gm.substitute and gm.left_on >= current_date))
		order by g.name`);
	return { person: { id: r.id, name: r.name, firstName: r.first, email: r.email }, jobs: { usher: r.usher, classes: classes.rows } };
}

export const hasJob = (j: PassJobs) => j.usher || j.classes.length > 0;

// ---------------------------------------------------------------------------
// Sign-in links (emailed, or a QR code in person)
// ---------------------------------------------------------------------------

async function createLogin(q: Q, personId: string, opts: { sentTo?: string | null; createdBy?: string | null; ip?: string | null }) {
	const token = newToken();
	// One instant for both, so the link lasts exactly 15 minutes from when it was made.
	const issued = new Date();
	const [row] = await q
		.insert(schema.passLogin)
		.values({ personId, tokenHash: tokenHash(token), sentTo: opts.sentTo ?? null, createdBy: opts.createdBy ?? null, requestIp: opts.ip ?? null, createdAt: issued, expiresAt: new Date(issued.getTime() + LOGIN_MINUTES * 60_000) })
		.returning();
	return { row, token };
}

/** The one answer /pass gives after "Send me a link", whatever was typed. */
export const SENT_MESSAGE = `If that email belongs to an usher or teacher here, a link is on its way. It works for ${LOGIN_MINUTES} minutes.`;

/**
 * "Send me a link". Sends a link to each living member or attender with this email on their record who
 * holds a job, within the rate limits (3 emails an hour per address, 10 per client address). Everyone
 * else gets nothing sent; the caller shows SENT_MESSAGE either way. The emails go out after this returns
 * (`delivery`), so the answer takes the same time whether or not anything is sent.
 */
export async function requestPassLink(input: unknown, ip: string | null): Promise<{ delivery: Promise<void> }> {
	const none = { delivery: Promise.resolve() };
	const email = String((input as { email?: unknown })?.email ?? '')
		.trim()
		.toLowerCase();
	if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return none;
	if (!(await isMailConfigured())) return none;
	const counts = await db.execute<{ by_email: number; by_ip: number }>(sql`
		select count(*) filter (where lower(sent_to) = ${email})::int as by_email,
			count(*) filter (where ${ip}::text is not null and request_ip = ${ip}::text)::int as by_ip
		from pass_login where sent_to is not null and created_at > now() - interval '1 hour'`);
	let { by_email: byEmail, by_ip: byIp } = counts.rows[0];
	const matches = await db.execute<{ id: string }>(sql`
		select p.id from person p where lower(trim(p.email)) = ${email} and ${isAssignableSql()} order by p.created_at`);
	const church = await getChurch();
	const outbox: { to: string; subject: string; text: string }[] = [];
	for (const m of matches.rows) {
		if (byEmail >= EMAILS_PER_ADDRESS_HOUR || byIp >= EMAILS_PER_IP_HOUR) break;
		const pj = await personAndJobs(db, m.id);
		if (!pj || !hasJob(pj.jobs)) continue;
		const token = await db.transaction(async (tx) => {
			const { row, token } = await createLogin(tx, pj.person.id, { sentTo: email, ip });
			// The token itself is never logged.
			await audit(tx, { userId: '', name: `${pj.person.name} (pass)`, ip }, { action: 'email', entity: 'pass_login', entityId: row.id, meta: { source: 'pass', personId: pj.person.id, to: email } });
			return token;
		});
		byEmail++;
		byIp++;
		outbox.push({
			to: email,
			subject: `Your pass for ${church.name}`,
			text: `Hello ${pj.person.firstName},\n\nOpen this link on the phone or tablet you will use at church. It sets up your pass for ${church.name}, works once, and stops working in ${LOGIN_MINUTES} minutes:\n\n${passLinkUrl(token)}\n\nAfter that, open the page from your home screen.\n\nIf you did not ask for this, you can ignore this email.\n`
		});
	}
	const delivery = (async () => {
		for (const msg of outbox) await sendMail(msg);
	})().catch((e) => console.error('[pass] email failed', e));
	return { delivery };
}

/** The setup page for a link: who it is for, or nothing when the link is unknown, used, expired or the person left. */
export async function openPassLogin(token: string): Promise<{ known: boolean; view: { name: string; church: string } | null }> {
	if (!TOKEN.test(token)) return { known: false, view: null };
	const [l] = await db.select().from(schema.passLogin).where(eq(schema.passLogin.tokenHash, tokenHash(token)));
	if (!l) return { known: false, view: null };
	if (l.usedAt || l.expiresAt <= new Date()) return { known: true, view: null };
	const pj = await personAndJobs(db, l.personId);
	if (!pj) return { known: true, view: null };
	return { known: true, view: { name: pj.person.name, church: (await getChurch()).name } };
}

/**
 * "Use this phone": marks the link used (once only), makes the device and returns its token for the
 * cookie. A third active device revokes the oldest and emails the person.
 */
export async function redeemPassLogin(token: string, opts: { ip: string | null; userAgent: string | null }) {
	if (!TOKEN.test(token)) return null;
	const now = new Date();
	const out = await db.transaction(async (tx) => {
		const [l] = await tx
			.update(schema.passLogin)
			.set({ usedAt: now })
			.where(and(eq(schema.passLogin.tokenHash, tokenHash(token)), isNull(schema.passLogin.usedAt), gt(schema.passLogin.expiresAt, now)))
			.returning();
		if (!l) return null;
		const pj = await personAndJobs(tx, l.personId);
		if (!pj) return null;
		const deviceToken = newToken();
		const label = deviceLabel(opts.userAgent);
		const [d] = await tx
			.insert(schema.passDevice)
			.values({ personId: pj.person.id, tokenHash: tokenHash(deviceToken), label, createdBy: l.createdBy, lastUsedAt: now, lastIp: opts.ip, expiresAt: deviceExpiry(now.getTime()) })
			.returning();
		await tx.update(schema.passLogin).set({ deviceId: d.id }).where(eq(schema.passLogin.id, l.id));
		const actor = { userId: '', name: `${pj.person.name} (pass, ${label})`, ip: opts.ip };
		await audit(tx, actor, {
			action: 'create',
			entity: 'pass_device',
			entityId: d.id,
			after: { id: d.id, personId: d.personId, label, expiresAt: d.expiresAt },
			meta: { source: 'pass', personId: pj.person.id, passDeviceId: d.id, device: label, via: l.createdBy ? 'in person' : 'email', loginId: l.id }
		});
		const active = await tx
			.select({ id: schema.passDevice.id, label: schema.passDevice.label })
			.from(schema.passDevice)
			.where(and(eq(schema.passDevice.personId, pj.person.id), isNull(schema.passDevice.revokedAt), gt(schema.passDevice.expiresAt, now)))
			.orderBy(asc(schema.passDevice.createdAt), asc(schema.passDevice.id));
		const replaced = active.filter((x) => x.id !== d.id).slice(0, Math.max(0, active.length - MAX_DEVICES));
		for (const old of replaced) {
			await tx.update(schema.passDevice).set({ revokedAt: now, revokedBy: 'system' }).where(eq(schema.passDevice.id, old.id));
			await audit(tx, actor, { action: 'delete', entity: 'pass_device', entityId: old.id, meta: { source: 'pass', personId: pj.person.id, revoked: true, reason: 'a newer device was set up', replacedBy: d.id, device: old.label } });
		}
		return { deviceToken, device: d, person: pj.person, replaced };
	});
	if (out?.replaced.length && out.person.email) {
		const church = await getChurch();
		await sendMail({
			to: out.person.email,
			subject: `Your pass for ${church.name} was set up on a new phone`,
			text: `Hello ${out.person.firstName},\n\nYour pass was set up on a new phone. If this wasn't you, tell the church office.\n\nThe oldest phone that held your pass no longer works.\n`
		}).catch(() => false);
	}
	return out;
}

// ---------------------------------------------------------------------------
// Requests from a phone that holds a pass
// ---------------------------------------------------------------------------

export interface Pass {
	person: PassPerson;
	device: { id: string; label: string; createdAt: Date };
	jobs: PassJobs;
}

export function setPassCookie(cookies: Cookies, token: string) {
	cookies.set(PASS_COOKIE, token, { path: '/pass', httpOnly: true, sameSite: 'lax', secure: config.secureCookies, maxAge: DEVICE_DAYS * 86_400 });
}
export function clearPassCookie(cookies: Cookies) {
	cookies.delete(PASS_COOKIE, { path: '/pass', httpOnly: true, sameSite: 'lax', secure: config.secureCookies });
}

/** One lookup per request: the layout and the page share it. */
const perRequest = new WeakMap<object, Promise<Pass | null>>();

/**
 * The pass this phone holds, or null: no cookie, an unknown, revoked or expired device, or a person who
 * is no longer a living member or attender. Each use moves the device's expiry to a year from now.
 */
export function loadPass(event: Pick<RequestEvent, 'cookies' | 'locals' | 'request'>): Promise<Pass | null> {
	const hit = perRequest.get(event.locals);
	if (hit) return hit;
	const p = readPass(event);
	perRequest.set(event.locals, p);
	return p;
}

async function readPass(event: Pick<RequestEvent, 'cookies' | 'locals' | 'request'>): Promise<Pass | null> {
	const token = event.cookies.get(PASS_COOKIE);
	if (!token || !TOKEN.test(token)) return null;
	const [d] = await db.select().from(schema.passDevice).where(eq(schema.passDevice.tokenHash, tokenHash(token)));
	const now = new Date();
	if (!d || d.revokedAt || d.expiresAt <= now) return null;
	const pj = await personAndJobs(db, d.personId);
	if (!pj) return null;
	const ip = event.locals.ip ?? null;
	if (!d.lastUsedAt || now.getTime() - d.lastUsedAt.getTime() > 60_000 || d.lastIp !== ip) {
		await db.update(schema.passDevice).set({ lastUsedAt: now, lastIp: ip, expiresAt: deviceExpiry(now.getTime()) }).where(eq(schema.passDevice.id, d.id));
		setPassCookie(event.cookies, token);
	}
	return { person: pj.person, device: { id: d.id, label: d.label, createdAt: d.createdAt }, jobs: pj.jobs };
}

/** A pass, or back to /pass (which asks for the email). */
export async function requirePass(event: Pick<RequestEvent, 'cookies' | 'locals' | 'request'>): Promise<Pass> {
	const p = await loadPass(event);
	if (!p) redirect(303, '/pass');
	return p;
}

export type PassJob = { usher: true } | { classId: string };

/** The audit actor for a write made with a pass: "Sarah Exampleton (pass, iPhone, Safari)". */
export function passActor(pass: Pass, ip: string | null) {
	return { userId: '', name: `${pass.person.name} (pass, ${pass.device.label})`, ip };
}
/** Audit meta for a write made with a pass. Add classId for anything about a class. */
export function passMeta(pass: Pass, extra: Record<string, unknown> = {}) {
	return { source: 'pass', personId: pass.person.id, passDeviceId: pass.device.id, device: pass.device.label, ...extra };
}

/**
 * A pass that holds this job. 403 when it does not (another class, a teacher at the count form), and,
 * unless needOpen is false, 403 with "This opens on Sunday at 8:15 am" outside the service-hours window.
 * Page loads pass needOpen: false and show the window; every write keeps the default.
 */
export async function requirePassJob(event: Pick<RequestEvent, 'cookies' | 'locals' | 'request'>, job: PassJob, opts: { needOpen?: boolean } = {}) {
	const pass = await requirePass(event);
	const ok = 'usher' in job ? pass.jobs.usher : pass.jobs.classes.some((c) => c.id === job.classId);
	if (!ok) error(403, "This pass can't open that page.");
	const window = await currentWindow();
	if ((opts.needOpen ?? true) && !window.open) error(403, window.message);
	const ip = event.locals.ip ?? null;
	return { pass, window, actor: passActor(pass, ip), meta: (extra: Record<string, unknown> = {}) => passMeta(pass, extra) };
}

// ---------------------------------------------------------------------------
// For administrators: ushers, in-person setup, devices, revoke
// ---------------------------------------------------------------------------

/** The Usher switch on a person's page. Only living members and attenders can be ushers. */
export async function setUsher(actor: Actor | null, personId: string, input: unknown) {
	const a = requireAny(actor, 'admin.users');
	const { usher } = z.object({ usher: z.boolean() }).parse(input);
	return db.transaction(async (tx) => {
		const [p] = await tx.select({ usher: schema.person.usher }).from(schema.person).where(and(eq(schema.person.id, personId), isNull(schema.person.deletedAt)));
		if (!p) error(404, 'Person not found.');
		if (usher) {
			const ok = await tx.execute(sql`select 1 from person p where p.id = ${personId} and ${isAssignableSql()}`);
			if (!ok.rows.length) error(400, 'Only members and attenders can be ushers.');
		}
		if (p.usher === usher) return { usher };
		await tx.update(schema.person).set({ usher, updatedAt: new Date() }).where(eq(schema.person.id, personId));
		await audit(tx, a, { action: 'update', entity: 'person', entityId: personId, before: { usher: p.usher }, after: { usher } });
		return { usher };
	});
}

/** "Set up a phone in person": a one-time QR code of a 15-minute link, for someone with no email on file. */
export async function createInPersonLink(actor: Actor | null, personId: string) {
	const a = requireAny(actor, 'admin.users');
	const [exists] = await db.select({ id: schema.person.id }).from(schema.person).where(and(eq(schema.person.id, personId), isNull(schema.person.deletedAt)));
	if (!exists) error(404, 'Person not found.');
	const pj = await personAndJobs(db, personId);
	if (!pj) error(400, 'Only living members and attenders can have a pass.');
	if (!hasJob(pj.jobs)) error(400, 'Make them an usher, or a teacher or helper of a class, first.');
	const { row, token } = await db.transaction(async (tx) => {
		const l = await createLogin(tx, personId, { createdBy: a.userId, ip: a.ip });
		await audit(tx, a, { action: 'create', entity: 'pass_login', entityId: l.row.id, meta: { personId, person: pj.person.name, inPerson: true, expiresAt: l.row.expiresAt } });
		return l;
	});
	const url = passLinkUrl(token);
	return { url, expiresAt: row.expiresAt, qr: await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, color: { dark: '#000000', light: '#ffffff' } }) };
}

export interface DeviceRow {
	id: string;
	personId: string;
	person: string;
	label: string;
	createdAt: Date;
	createdBy: string | null;
	lastUsedAt: Date | null;
	lastIp: string | null;
	expiresAt: Date;
	flags: string[];
}

/**
 * Active devices (all, or one person's), with flags for unusual use from the audit rows passes write:
 * a device set up this week, one pass entering for more than one class, and a count changed three or
 * more times in a day.
 */
export async function listPassDevices(actor: Actor | null, opts: { personId?: string } = {}): Promise<DeviceRow[]> {
	requireAny(actor, 'admin.users');
	const rows = await db.execute<{
		id: string;
		person_id: string;
		person: string;
		label: string;
		created_at: Date;
		created_by: string | null;
		last_used_at: Date | null;
		last_ip: string | null;
		expires_at: Date;
		new_device: boolean;
		classes: number;
		count_edits: number;
	}>(sql`
		select d.id, d.person_id, coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as person, d.label, d.created_at, d.created_by,
			d.last_used_at, d.last_ip, d.expires_at,
			d.created_at > now() - interval '7 days' as new_device,
			(select count(distinct a.meta->>'classId')::int from audit_log a
				where a.meta->>'source' = 'pass' and a.meta->>'passDeviceId' = d.id::text and a.meta ? 'classId' and a.at > now() - interval '30 days') as classes,
			coalesce((select max(n)::int from (select count(*) as n from audit_log a
				where a.meta->>'source' = 'pass' and a.meta->>'passDeviceId' = d.id::text and a.entity = 'service_count' and a.action = 'update' and a.at > now() - interval '30 days'
				group by a.entity_id, a.at::date) x), 0) as count_edits
		from pass_device d join person p on p.id = d.person_id
		where d.revoked_at is null and d.expires_at > now() ${opts.personId ? sql`and d.person_id = ${opts.personId}` : sql``}
		order by p.last_name, p.first_name, d.created_at`);
	return rows.rows.map((r) => {
		const flags: string[] = [];
		if (r.new_device) flags.push('New device this week');
		if (r.classes > 1) flags.push('Used for more than one class');
		if (r.count_edits >= 3) flags.push('A count changed several times');
		return {
			id: r.id,
			personId: r.person_id,
			person: r.person,
			label: r.label,
			createdAt: new Date(r.created_at),
			createdBy: r.created_by,
			lastUsedAt: r.last_used_at ? new Date(r.last_used_at) : null,
			lastIp: r.last_ip,
			expiresAt: new Date(r.expires_at),
			flags
		};
	});
}

/** The Pass card on a person's page: their jobs and active devices. */
export async function personPasses(actor: Actor | null, personId: string) {
	requireAny(actor, 'admin.users');
	const pj = await personAndJobs(db, personId);
	return {
		eligible: Boolean(pj),
		jobs: pj?.jobs ?? { usher: false, classes: [] },
		hasEmail: Boolean(pj?.person.email),
		devices: await listPassDevices(actor, { personId })
	};
}

/** Revoke one device: it stops working on its next request. */
export async function revokePassDevice(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'admin.users');
	if (!/^[0-9a-f-]{36}$/i.test(id)) error(404, 'Not found.');
	return db.transaction(async (tx) => {
		const [d] = await tx.select().from(schema.passDevice).where(eq(schema.passDevice.id, id));
		if (!d) error(404, 'Not found.');
		if (d.revokedAt) return { ok: true };
		await tx.update(schema.passDevice).set({ revokedAt: new Date(), revokedBy: a.userId }).where(eq(schema.passDevice.id, id));
		await audit(tx, a, { action: 'delete', entity: 'pass_device', entityId: id, before: { label: d.label, personId: d.personId }, meta: { revoked: true, personId: d.personId } });
		return { ok: true };
	});
}
