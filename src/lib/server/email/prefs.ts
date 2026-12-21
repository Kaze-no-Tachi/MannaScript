/**
 * Which emails the church sends (Settings, Email), the edited subject lines and openings, and each
 * person's digest opt-outs (My account, or the unsubscribe link in the email).
 */
import { error } from '@sveltejs/kit';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';
import { EMAILS, emailDef, isEmailKey } from './catalog';
import { unknownPlaceholders, type EmailDef, type Override } from './define';
import { readUnsubscribeToken } from './unsubscribe';

export { unsubscribeUrl } from './unsubscribe';

export interface EmailPrefs {
	templates: Record<string, Override>;
	/** Role keys that get the weekly summary. */
	weeklySummaryRoles: string[];
}

const prefsSchema = z.object({
	templates: z.record(z.string(), z.object({ enabled: z.boolean().optional(), subject: z.string().max(200).optional(), intro: z.string().max(1000).optional() })).default({}),
	weeklySummaryRoles: z.array(z.string()).default(['pastor'])
});

export async function emailPrefs(): Promise<EmailPrefs> {
	const [row] = await db.select().from(schema.setting).where(eq(schema.setting.key, 'emails'));
	return prefsSchema.parse(row?.value ?? {});
}

/** Required emails are always on; optional ones follow the church's switch, or their default. */
export function isOn(def: EmailDef, prefs: EmailPrefs) {
	if (def.required) return true;
	return prefs.templates[def.key]?.enabled ?? def.defaultOn;
}

async function savePrefs(a: Actor, before: EmailPrefs, after: EmailPrefs, meta: Record<string, unknown>) {
	await db.transaction(async (tx) => {
		await tx
			.insert(schema.setting)
			.values({ key: 'emails', value: after })
			.onConflictDoUpdate({ target: schema.setting.key, set: { value: after, updatedAt: sql`now()` } });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'emails', before, after, meta });
	});
}

/** For Settings, Email: every email with its switch, subject and opening (edited or default). */
export async function emailCatalog(actor: Actor | null) {
	requireAny(actor, 'admin.settings');
	const prefs = await emailPrefs();
	return {
		emails: EMAILS.filter((d) => d.editable !== false).map((d) => {
			const o = prefs.templates[d.key] ?? {};
			return {
				key: d.key,
				label: d.label,
				group: d.group,
				description: d.description,
				required: d.required,
				digest: d.digest,
				on: isOn(d, prefs),
				subject: o.subject || d.subject,
				intro: o.intro || d.intro,
				edited: Boolean(o.subject || o.intro),
				defaultSubject: d.subject,
				defaultIntro: d.intro,
				vars: { church: "the church's name", ...d.vars }
			};
		}),
		weeklySummaryRoles: prefs.weeklySummaryRoles
	};
}

const templateInput = z.object({
	enabled: z.boolean().optional(),
	subject: z.string().trim().max(200).optional(),
	intro: z.string().trim().max(1000).optional()
});

/** Turns an optional email on or off, or edits its subject and opening. Empty text goes back to the default. */
export async function updateEmailTemplate(actor: Actor | null, key: string, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	if (!isEmailKey(key)) error(404, 'No such email.');
	const def = emailDef(key);
	if (def.editable === false) error(400, 'This email cannot be changed.');
	const d = templateInput.parse(input);
	if (d.enabled === false && def.required) error(400, `"${def.label}" is required and can't be turned off.`);
	for (const [field, text] of [['subject', d.subject], ['opening', d.intro]] as const) {
		if (!text) continue;
		const bad = unknownPlaceholders(def, text);
		if (bad.length) error(400, `The ${field} uses {${bad[0]}}, which this email doesn't have. Use ${['church', ...Object.keys(def.vars)].map((v) => `{${v}}`).join(', ')}.`);
		if (/[\u2014]/.test(text)) error(400, `Use a comma or a period instead of a long dash in the ${field}.`);
	}
	const before = await emailPrefs();
	const cur = { ...(before.templates[key] ?? {}) };
	if (d.enabled !== undefined && !def.required) cur.enabled = d.enabled;
	if (d.subject !== undefined) cur.subject = d.subject === def.subject ? '' : d.subject;
	if (d.intro !== undefined) cur.intro = d.intro === def.intro ? '' : d.intro;
	for (const k of ['subject', 'intro'] as const) if (!cur[k]) delete cur[k];
	const after: EmailPrefs = { ...before, templates: { ...before.templates, [key]: cur } };
	if (!Object.keys(cur).length) delete after.templates[key];
	await savePrefs(a, before, after, { email: key });
	return (await emailCatalog(a)).emails.find((e) => e.key === key)!;
}

export async function updateWeeklySummaryRoles(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const { roles } = z.object({ roles: z.array(z.string().max(60)).max(50) }).parse(input);
	const known = new Set((await db.select({ key: schema.role.key }).from(schema.role)).map((r) => r.key));
	if (roles.some((r) => !known.has(r))) error(400, 'Unknown role.');
	const before = await emailPrefs();
	const after = { ...before, weeklySummaryRoles: [...new Set(roles)] };
	await savePrefs(a, before, after, { email: 'weekly_summary' });
	return { weeklySummaryRoles: after.weeklySummaryRoles };
}

// ---------------------------------------------------------------------------
// Digest opt-outs and the unsubscribe link
// ---------------------------------------------------------------------------

export const DIGESTS = () => EMAILS.filter((d) => d.digest);

export async function isOptedOut(recipient: string, key: string) {
	const [r] = await db.select().from(schema.emailOptOut).where(and(eq(schema.emailOptOut.recipient, recipient), eq(schema.emailOptOut.emailKey, key)));
	return Boolean(r);
}

async function setOptOut(recipient: string, key: string, off: boolean) {
	if (off) await db.insert(schema.emailOptOut).values({ recipient, emailKey: key }).onConflictDoNothing();
	else await db.delete(schema.emailOptOut).where(and(eq(schema.emailOptOut.recipient, recipient), eq(schema.emailOptOut.emailKey, key)));
}

/** My account: the digests, whether the church sends each, and whether I get it. */
export async function myDigests(actor: Actor | null) {
	const a = requireAny(actor);
	const prefs = await emailPrefs();
	const out = [];
	for (const d of DIGESTS()) out.push({ key: d.key, label: d.label, description: d.description, churchOn: isOn(d, prefs), mine: !(await isOptedOut(`user:${a.userId}`, d.key)) });
	return out;
}

export async function setMyDigest(actor: Actor | null, input: unknown) {
	const a = requireAny(actor);
	const d = z.object({ key: z.string(), on: z.boolean() }).parse(input);
	if (!isEmailKey(d.key) || !emailDef(d.key).digest) error(400, 'Only digests can be turned off for yourself.');
	await setOptOut(`user:${a.userId}`, d.key, !d.on);
	await audit(db, a, { action: 'update', entity: 'email_opt_out', entityId: a.userId, after: { email: d.key, on: d.on } });
	return { key: d.key, on: d.on };
}

/** The unsubscribe page: who and which email, so it can ask before doing it. */
export async function describeUnsubscribe(token: string) {
	const t = readUnsubscribeToken(token);
	if (!t) return null;
	return { label: emailDef(t.key).label, off: await isOptedOut(t.recipient, t.key) };
}

/** One click: this recipient stops getting this digest. */
export async function unsubscribe(token: string, ip: string | null) {
	const t = readUnsubscribeToken(token);
	if (!t) error(404, 'That link is not valid.');
	await setOptOut(t.recipient, t.key, true);
	await audit(db, { userId: t.recipient.startsWith('user:') ? t.recipient.slice(5) : '', name: 'Unsubscribe link', ip }, { action: 'update', entity: 'email_opt_out', entityId: t.recipient, after: { email: t.key, on: false }, meta: { via: 'unsubscribe link' } });
	return { label: emailDef(t.key).label };
}
