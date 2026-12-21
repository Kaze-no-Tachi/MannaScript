/**
 * The Go live readiness checklist (Settings, Go live): each item green (ok), amber (warn) or red (stop),
 * with a link to where it is fixed. An administrator may dismiss an amber or red item (audited); the
 * Settings badge counts the red and amber items that are not dismissed.
 *
 * Nothing here looks anything up on the network except the certificate check, and that only when the
 * page asks for it (live); the badge uses the last result. SPF, DKIM and DMARC come from the last check
 * an administrator ran on Settings, Email.
 */
import { error } from '@sveltejs/kit';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';
import { config } from '../config';
import { getChurch } from './settings';
import { getTwoFactorPolicy } from './securityPolicy';
import { demoRowCount, removedInfo } from './goLive';
import { hasGivingPermission } from '#lib/permissions';
import { fmtDate } from '#lib/format';

export const CHECK_KEYS = ['demo', 'seed_demo', 'two_factor', 'email', 'backups', 'storage', 'https', 'church', 'users', 'import'] as const;
export type CheckKey = (typeof CHECK_KEYS)[number];
export type CheckStatus = 'ok' | 'warn' | 'stop';

export interface Check {
	key: CheckKey;
	label: string;
	status: CheckStatus;
	/** What was found, one or more plain sentences. */
	detail: string[];
	/** Where it is fixed (null when it is fixed on the server, in .env). */
	href: string | null;
	dismissed: { by: string; at: string } | null;
}

interface ReadinessState {
	dismissed?: Partial<Record<CheckKey, { by: string; at: string }>>;
	byHand?: { by: string; at: string } | null;
	cert?: { checkedAt: string; host: string; validTo: string | null; error: string | null };
}

async function state(): Promise<ReadinessState> {
	const [row] = (await db.execute<{ value: ReadinessState }>(sql`select value from setting where key = 'readiness'`)).rows;
	return row?.value ?? {};
}

async function saveState(q: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0], s: ReadinessState) {
	await q.execute(sql`insert into setting (key, value) values ('readiness', ${JSON.stringify(s)}::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()`);
}

const worst = (...s: CheckStatus[]): CheckStatus => (s.includes('stop') ? 'stop' : s.includes('warn') ? 'warn' : 'ok');
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** The demo church's own details (seed.ts), still in Church details. */
export function demoChurchDetails(c: { name: string; address: string; phone: string; pastorName: string }) {
	return c.name === 'Example Baptist Church' || /\bSample Street\b/.test(c.address) || /555-01\d\d/.test(c.phone) || /\bExample Pastor\b/.test(c.pastorName);
}

/** How many days the HTTPS certificate of host has left, or the reason it could not be read. */
export async function certificateDaysLeft(host: string, port = 443): Promise<{ validTo: string | null; error: string | null }> {
	const tls = await import('node:tls');
	return new Promise((resolve) => {
		const socket = tls.connect({ host, port, servername: host, timeout: 5000 }, () => {
			const cert = socket.getPeerCertificate();
			const authorized = socket.authorized;
			socket.end();
			if (!cert?.valid_to) resolve({ validTo: null, error: 'No certificate was offered.' });
			else if (!authorized) resolve({ validTo: new Date(cert.valid_to).toISOString(), error: `The certificate is not trusted (${socket.authorizationError}).` });
			else resolve({ validTo: new Date(cert.valid_to).toISOString(), error: null });
		});
		socket.on('timeout', () => {
			socket.destroy();
			resolve({ validTo: null, error: 'The site did not answer within 5 seconds.' });
		});
		socket.on('error', (e) => resolve({ validTo: null, error: e.message }));
	});
}

/**
 * The checklist. live checks the certificate now (the Go live page); otherwise the last result is used
 * (the badge).
 */
export async function readiness(opts: { live?: boolean } = {}): Promise<Check[]> {
	const s = await state();
	const checks: Omit<Check, 'dismissed'>[] = [];

	// Demo data
	const removed = await removedInfo();
	const demoRows = await demoRowCount();
	checks.push({
		key: 'demo',
		label: 'Demo data',
		status: demoRows ? 'stop' : 'ok',
		detail: demoRows ? [`${plural(demoRows, 'demo record is', 'demo records are')} still here. Remove them below before real records go in.`] : [removed ? `None present. Removed ${fmtDate(removed.at.slice(0, 10))}.` : 'None present.'],
		href: '/settings/go-live#remove'
	});

	// SEED_DEMO
	checks.push({
		key: 'seed_demo',
		label: 'SEED_DEMO is off',
		status: config.seedDemo ? 'stop' : 'ok',
		detail: config.seedDemo ? ['SEED_DEMO is on. If the database were ever emptied, the demo church would load again. Set SEED_DEMO=false in .env and restart.'] : ['Off. An empty database will not load the demo church.'],
		href: null
	});

	// Two-factor
	const policy = await getTwoFactorPolicy();
	const givingUsers = (
		await db.execute<{ name: string; enabled: boolean | null; perms: string[] | null }>(sql`
		select u.name, u.two_factor_enabled as enabled,
			(select array_agg(distinct p) from user_role ur join role r on r.id = ur.role_id, unnest(r.permissions) p where ur.user_id = u.id) as perms
		from "user" u where u.active and u.deleted_at is null and not u.demo`)
	).rows.filter((u) => hasGivingPermission(u.perms ?? []));
	const without = givingUsers.filter((u) => !u.enabled);
	const policyOk = policy === 'giving_roles' || policy === 'everyone';
	checks.push({
		key: 'two_factor',
		label: 'Two-factor sign-in',
		status: worst(policyOk ? 'ok' : 'stop', without.length ? 'warn' : 'ok'),
		detail: [
			policyOk ? `Required for ${policy === 'everyone' ? 'everyone' : 'everyone who can see giving'}.` : 'Each account decides for itself. Require it for everyone who can see giving.',
			without.length ? `${plural(without.length, 'user who can see giving has', 'users who can see giving have')} not set it up yet: ${without.map((u) => u.name).join(', ')}.` : givingUsers.length ? 'Every user who can see giving has set it up.' : 'No real user can see giving yet.'
		],
		href: '/settings/church#two-factor'
	});

	// Email
	const { resolveMailConfig } = await import('../mail');
	const mail = await resolveMailConfig();
	const [test] = (await db.execute<{ at: string | null }>(sql`select max(created_at)::text as at from email_log where email_key = 'test' and status = 'sent' and created_at > now() - interval '30 days'`)).rows;
	const [dnsRow] = (await db.execute<{ value: { domain: string; checkedAt: string; found: Record<string, boolean> } }>(sql`select value from setting where key = 'email_dns'`)).rows;
	const dns = dnsRow?.value;
	const missing = dns ? ['SPF', 'DKIM', 'DMARC'].filter((n) => !dns.found[n]) : [];
	checks.push({
		key: 'email',
		label: 'Email',
		status: !mail ? 'stop' : worst(test?.at ? 'ok' : 'warn', !dns || missing.length ? 'warn' : 'ok'),
		detail: !mail
			? ['Outgoing email is not set up, so invitations, password links and digests cannot be sent.']
			: [
					'Outgoing email is set up.',
					test?.at ? `A test was sent ${fmtDate(test.at.slice(0, 10))}.` : 'No test email has been sent in the last 30 days. Send one.',
					!dns ? 'SPF, DKIM and DMARC have not been checked. Run the check.' : missing.length ? `${missing.join(', ')} ${missing.length === 1 ? 'was' : 'were'} not found for ${dns.domain}.` : `SPF, DKIM and DMARC were found for ${dns.domain}.`
				],
		href: '/settings/email'
	});

	// Backups
	const { listBackupsRaw, offsiteStatus } = await import('./backup');
	const nightly = (await listBackupsRaw()).filter((b) => b.kind === 'scheduled');
	const last = nightly[0];
	const fresh = last && Date.now() - Date.parse(last.createdAt) <= 26 * 3600_000;
	const off = await offsiteStatus();
	checks.push({
		key: 'backups',
		label: 'Backups',
		status: worst(!config.backupEnabled || !fresh ? 'stop' : 'ok', !off.configured ? 'warn' : off.problem ? 'stop' : 'ok'),
		detail: [
			!config.backupEnabled ? 'Nightly backups are turned off (BACKUP_ENABLED).' : fresh ? `The last nightly backup finished ${fmtDate(last.createdAt.slice(0, 10))}.` : last ? `The last nightly backup is more than 26 hours old (${fmtDate(last.createdAt.slice(0, 10))}).` : 'No nightly backup has run yet.',
			!off.configured ? 'No off-site copy is set up. A fire or a failed disk would take the backups with it.' : !off.recipientSet ? 'Off-site copies are not being made: no encryption key is set (BACKUP_AGE_RECIPIENT).' : off.problem ? 'The off-site copy needs attention.' : 'The off-site copy is current, and encrypted before it leaves this server.'
		],
		href: '/settings/backups'
	});

	// Storage
	const { measureDisks } = await import('./storageReport');
	const disks = await measureDisks().catch(() => []);
	const full = disks.filter((d) => d.total > 0 && d.used / d.total >= 0.8);
	checks.push({
		key: 'storage',
		label: 'Storage',
		status: worst(config.filesStorage === 'r2' ? 'ok' : 'warn', full.length ? 'stop' : 'ok'),
		detail: [
			config.filesStorage === 'r2' ? 'Documents and photos are kept in R2.' : 'Documents and photos are on this server’s disk. R2 keeps them off the server.',
			full.length ? `${full.map((d) => `${d.label} is ${Math.round((d.used / d.total) * 100)}% full`).join('; ')}.` : 'Every disk is under 80% full.'
		],
		href: '/settings/storage'
	});

	// HTTPS
	const https = config.baseUrl.startsWith('https://');
	let cert = s.cert && s.cert.host === (https ? new URL(config.baseUrl).hostname : '') ? s.cert : null;
	if (https) {
		const host = new URL(config.baseUrl).hostname;
		if (opts.live) {
			cert = { checkedAt: new Date().toISOString(), host, ...(await certificateDaysLeft(host)) };
			await saveState(db, { ...(await state()), cert });
		}
	}
	const days = cert?.validTo ? Math.floor((Date.parse(cert.validTo) - Date.now()) / 86_400_000) : null;
	checks.push({
		key: 'https',
		label: 'HTTPS',
		status: !https ? 'stop' : !cert ? 'warn' : cert.error && days === null ? 'warn' : cert.error || days === null || days <= 14 ? 'stop' : 'ok',
		detail: !https
			? [`BASE_URL is ${config.baseUrl}, not an https address. Sign-ins and giving travel unprotected.`]
			: [`BASE_URL is ${config.baseUrl}.`, !cert ? 'The certificate has not been checked yet. Open this page to check it.' : cert.error && days === null ? `The certificate could not be checked: ${cert.error}` : cert.error ? cert.error : days !== null && days <= 14 ? `The certificate runs out in ${plural(Math.max(days, 0), 'day', 'days')}.` : `The certificate is good for ${days} more days.`],
		href: null
	});

	// Church details
	const church = await getChurch();
	const need = [
		['name', church.name],
		['address', church.address],
		['phone', church.phone],
		["pastor's name", church.pastorName],
		['service times', church.serviceTimes.length ? 'x' : ''],
		['a logo for white paper', church.paperLogoKey ?? '']
	].filter(([, v]) => !v).map(([k]) => k);
	const demoDetails = demoChurchDetails(church);
	checks.push({
		key: 'church',
		label: 'Church details',
		status: worst(demoDetails ? 'stop' : 'ok', need.length ? 'warn' : 'ok'),
		detail: [
			...(demoDetails ? ['Church details still have the demo church’s name, address, phone or pastor. Put in your own.'] : []),
			need.length ? `Missing: ${need.join(', ')}.` : 'Name, address, phone, pastor’s name, service times and a logo for white paper are all set.'
		],
		href: '/settings/church'
	});

	// Users
	const users = (
		await db.execute<{ name: string; linked: boolean; placeholder: boolean; staff: boolean }>(sql`
		select u.name, (p.id is not null and p.deleted_at is null and not p.account_placeholder) as linked,
			coalesce(p.account_placeholder and p.deleted_at is null, false) as placeholder, u.staff_without_person as staff
		from "user" u left join person p on p.id = u.person_id
		where u.deleted_at is null and u.active and not u.demo`)
	).rows;
	const unlinked = users.filter((u) => !u.linked && !u.staff);
	const [{ n: placeholders }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from person where account_placeholder and deleted_at is null`)).rows;
	checks.push({
		key: 'users',
		label: 'Users',
		status: unlinked.length || placeholders ? 'warn' : 'ok',
		detail: [
			unlinked.length ? `Not linked to a person yet: ${unlinked.map((u) => u.name).join(', ')}. Link each one, or mark them as staff without a person record.` : 'Every user is linked to a real person, or marked as staff without one.',
			...(placeholders ? [`${plural(placeholders, 'account placeholder is', 'account placeholders are')} left. Link each to the real person.`] : [])
		],
		href: '/settings/users'
	});

	// Import
	const [imp] = (await db.execute<{ at: string | null }>(sql`select max(created_at)::text as at from import_run where status = 'applied'`)).rows;
	checks.push({
		key: 'import',
		label: 'Import',
		status: imp?.at || s.byHand ? 'ok' : 'warn',
		detail: [imp?.at ? `An import was applied ${fmtDate(imp.at.slice(0, 10))}.` : s.byHand ? `Marked “We're entering by hand” by ${s.byHand.by}.` : 'Nothing has been imported. Import from Servant Keeper or a spreadsheet, or mark that you are entering by hand.'],
		href: '/settings/import'
	});

	return checks.map((c) => ({ ...c, dismissed: c.status === 'ok' ? null : (s.dismissed?.[c.key] ?? null) }));
}

/** Red and amber items not dismissed (the Settings badge). */
export async function readinessCount() {
	return (await readiness()).filter((c) => c.status !== 'ok' && !c.dismissed).length;
}

const dismissInput = z.object({ dismissed: z.boolean() });

/** Dismisses an amber or red item, or brings it back. Audited. */
export async function dismissCheck(actor: Actor | null, key: string, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	if (!(CHECK_KEYS as readonly string[]).includes(key)) error(404, 'No such check.');
	const { dismissed } = dismissInput.parse(input);
	const s = await state();
	const before = s.dismissed?.[key as CheckKey] ?? null;
	const next = { ...(s.dismissed ?? {}) };
	if (dismissed) next[key as CheckKey] = { by: a.name, at: new Date().toISOString() };
	else delete next[key as CheckKey];
	await db.transaction(async (tx) => {
		await saveState(tx, { ...s, dismissed: next });
		await audit(tx, a, { action: 'update', entity: 'readiness', entityId: key, before: { dismissed: before }, after: { dismissed: next[key as CheckKey] ?? null } });
	});
	const { clearNavCounts } = await import('./navCounts');
	clearNavCounts(a.userId);
	return { ok: true };
}

/** "We're entering by hand": the Import item is done without an import. Audited. */
export async function setEnteringByHand(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const { byHand } = z.object({ byHand: z.boolean() }).parse(input);
	const s = await state();
	const next = byHand ? { by: a.name, at: new Date().toISOString() } : null;
	await db.transaction(async (tx) => {
		await saveState(tx, { ...s, byHand: next });
		await audit(tx, a, { action: 'update', entity: 'readiness', entityId: 'import', before: { byHand: s.byHand ?? null }, after: { byHand: next } });
	});
	const { clearNavCounts } = await import('./navCounts');
	clearNavCounts(a.userId);
	return { ok: true };
}

/** Everything Settings, Go live shows. */
export async function goLivePage(actor: Actor | null) {
	const a = requireAny(actor, 'admin.settings');
	const { dryRun } = await import('./goLive');
	return { checks: await readiness({ live: true }), dryRun: await dryRun(a) };
}
