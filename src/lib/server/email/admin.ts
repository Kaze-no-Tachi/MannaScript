/**
 * Settings, Email: the sent-mail log, previews, and the deliverability check.
 *
 * The deliverability check is the only network call MannaScript makes besides sending mail itself, and it
 * runs only when an administrator presses the button: three DNS lookups for the from address's domain.
 */
import { error } from '@sveltejs/kit';
import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db';
import { requireAny, type Actor } from '../actor';
import { config } from '../config';
import { fromAddress, resolveMailConfig } from '../mail';
import { emailDef, isEmailKey } from './catalog';
import { renderEmail } from './define';
import { loadBrand, logoDataUrlFor } from './brand';
import { emailPrefs } from './prefs';

export const LOG_STATUSES = ['queued', 'sent', 'retrying', 'failed'] as const;

export async function sentMail(actor: Actor | null, input: unknown = {}) {
	requireAny(actor, 'admin.settings');
	const q = z.object({ status: z.enum(LOG_STATUSES).optional(), email: z.string().max(60).optional(), limit: z.coerce.number().int().min(1).max(500).default(200) }).parse(input);
	const where: SQL[] = [];
	if (q.status) where.push(eq(schema.emailLog.status, q.status));
	if (q.email && isEmailKey(q.email)) where.push(eq(schema.emailLog.emailKey, q.email));
	const rows = await db
		.select()
		.from(schema.emailLog)
		.where(where.length ? and(...where) : undefined)
		.orderBy(desc(schema.emailLog.createdAt))
		.limit(q.limit);
	const [counts] = (await db.execute<{ failed: number; retrying: number }>(sql`select count(*) filter (where status = 'failed' and created_at > now() - interval '7 days')::int as failed, count(*) filter (where status = 'retrying')::int as retrying from email_log`)).rows;
	return {
		rows: rows.map((r) => ({
			id: r.id,
			at: r.createdAt,
			sentAt: r.sentAt,
			to: r.to,
			email: r.emailKey,
			label: isEmailKey(r.emailKey) ? emailDef(r.emailKey).label : r.emailKey,
			subject: r.subject,
			status: r.status,
			attempts: r.attempts,
			error: r.error,
			by: r.causedByName ?? 'MannaScript'
		})),
		counts
	};
}

/** One email with sample content, in the church's layout, as a page (Settings, Email, Preview). */
export async function previewEmail(actor: Actor | null, key: string, input: unknown = {}) {
	requireAny(actor, 'admin.settings');
	if (!isEmailKey(key)) error(404, 'No such email.');
	const draft = z.object({ subject: z.string().max(200).optional(), intro: z.string().max(1000).optional() }).parse(input);
	const def = emailDef(key);
	const prefs = await emailPrefs();
	const { brand, logo } = await loadBrand();
	const override = { ...prefs.templates[key], ...(draft.subject ? { subject: draft.subject } : {}), ...(draft.intro ? { intro: draft.intro } : {}) };
	return renderEmail(def, def.sample, brand, override, { logoSrc: logoDataUrlFor(logo), unsubscribeUrl: def.digest ? `${config.baseUrl.replace(/\/$/, '')}/unsubscribe/preview` : undefined });
}


type Check = { name: 'SPF' | 'DKIM' | 'DMARC'; found: boolean; detail: string; explain: string };

/**
 * Looks up SPF, DKIM and DMARC for the from address's domain. DKIM keys live under a selector the mail
 * provider picks, so the common ones are tried. Never blocks sending.
 */
export async function checkDeliverability(actor: Actor | null, resolver?: { resolveTxt(name: string): Promise<string[][]> }) {
	requireAny(actor, 'admin.settings');
	const c = await resolveMailConfig();
	if (!c) error(400, 'Set up the mail server first.');
	const domain = fromAddress(c.from).split('@')[1]?.toLowerCase();
	if (!domain || domain.endsWith('.test') || domain.endsWith('.invalid')) error(400, 'The send-from address has no domain to check.');
	const dns = resolver ?? (await import('node:dns/promises'));
	const txt = async (name: string) => {
		try {
			return (await dns.resolveTxt(name)).map((parts) => parts.join(''));
		} catch {
			return [];
		}
	};
	const spf = (await txt(domain)).find((t) => /^v=spf1\b/i.test(t));
	const dmarc = (await txt(`_dmarc.${domain}`)).find((t) => /^v=DMARC1\b/i.test(t));
	let dkim: string | null = null;
	for (const sel of ['default', 'google', 'selector1', 'selector2', 'k1', 'k2', 's1', 's2', 'mail', 'dkim', 'smtp', 'mxvault', 'zoho', 'protonmail', 'fm1']) {
		if ((await txt(`${sel}._domainkey.${domain}`)).some((t) => /v=DKIM1|p=/i.test(t))) {
			dkim = sel;
			break;
		}
	}
	const checks: Check[] = [
		{ name: 'SPF', found: Boolean(spf), detail: spf ?? 'No SPF record.', explain: 'Says which mail servers may send for your domain. Without it, mail may land in spam.' },
		{ name: 'DKIM', found: Boolean(dkim), detail: dkim ? `Found under the selector "${dkim}".` : 'Not found under the usual selectors. Your mail provider may use another one.', explain: 'A signature that proves the email really came from your domain. Your mail provider sets it up.' },
		{ name: 'DMARC', found: Boolean(dmarc), detail: dmarc ?? 'No DMARC record.', explain: 'Tells other mail servers what to do with email that fails SPF or DKIM. Gmail and Yahoo expect one.' }
	];
	const result = { domain, checks, checkedAt: new Date().toISOString() };
	// Kept for the Go live checklist, which never looks DNS up itself.
	const kept = { domain, checkedAt: result.checkedAt, found: Object.fromEntries(checks.map((c) => [c.name, c.found])) };
	await db.execute(sql`insert into setting (key, value) values ('email_dns', ${JSON.stringify(kept)}::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()`);
	return result;
}
