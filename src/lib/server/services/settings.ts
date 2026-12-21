import { error } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';
import { config } from '../config';
import { resolveMailConfig } from '../mail';
import { TWO_FACTOR_POLICIES, clearTwoFactorPolicyCache, getTwoFactorPolicy, twoFactorRequiredFor } from './securityPolicy';
import { hasGivingPermission } from '#lib/permissions';

export const churchSettingsSchema = z.object({
	name: z.string().trim().min(1).max(120),
	address: z.string().trim().max(200).default(''),
	city: z.string().trim().max(120).default(''),
	state: z.string().trim().max(40).default(''),
	zip: z.string().trim().max(20).default(''),
	phone: z.string().trim().max(40).default(''),
	pastorName: z.string().trim().max(120).default(''),
	clerkName: z.string().trim().max(120).default(''),
	// Branding for printed pieces (Settings › Church details › Branding)
	shortName: z.string().trim().max(40).default(''),
	tagline: z.string().trim().max(120).default(''),
	email: z.union([z.literal(''), z.string().trim().email('Enter an email address.')]).default(''),
	/** Replies to MannaScript's emails go here (Settings › Church details). Blank uses the send-from address. */
	replyToEmail: z.union([z.literal(''), z.string().trim().email('Enter an email address for replies.')]).default(''),
	website: z.string().trim().max(120).default(''),
	serviceTimes: z.array(z.string().trim().min(1).max(80)).max(12).default([]),
	primaryColor: z.union([z.literal(''), z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a color like #1F4E79.')]).default(''),
	accentColor: z.union([z.literal(''), z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a color like #B07A1F.')]).default(''),
	/** Set by the logo upload, never typed. */
	logoKey: z.string().regex(/^[0-9a-f-]{36}$/).nullable().default(null),
	/** The logo for white paper (printed pieces and email), set by its own upload. logoKey is for dark backgrounds. */
	paperLogoKey: z.string().regex(/^[0-9a-f-]{36}$/).nullable().default(null),
	/** Planned features in the menu, marked Soon (see src/lib/nav.ts). Off hides them and /soon/* is a 404. */
	showSoon: z.boolean().default(true),
	/** MCP (Settings › Church details › Integrations): off by default. Off, /mcp and its sign-in answer 404. */
	mcpEnabled: z.boolean().default(false)
});
export type ChurchSettings = z.infer<typeof churchSettingsSchema>;

export async function getChurch(): Promise<ChurchSettings> {
	const [row] = await db.select().from(schema.setting).where(eq(schema.setting.key, 'church'));
	return churchSettingsSchema.parse(row?.value ?? { name: config.churchName });
}

/** The two-factor policy an install starts with: new installs protect giving; older ones keep per-account. */
export const initialTwoFactorPolicy = (existingUsers: number) => (existingUsers === 0 ? 'giving_roles' : 'per_account');

export async function ensureSettings() {
	await db
		.insert(schema.setting)
		.values({ key: 'church', value: churchSettingsSchema.parse({ name: config.churchName }) })
		.onConflictDoNothing();
	// The two-factor policy: a new install (no users yet) starts with "everyone who can see giving";
	// an install from before this setting existed keeps what it had (each account decides).
	const [{ n }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from "user"`)).rows;
	await db
		.insert(schema.setting)
		.values({ key: 'security', value: { twoFactorPolicy: initialTwoFactorPolicy(n) } })
		.onConflictDoNothing();
	clearTwoFactorPolicyCache();
}

/** True when BASE_URL is an https address on the open internet (not localhost or a private network). */
export function publicHttps(url = config.baseUrl) {
	try {
		const u = new URL(url);
		if (u.protocol !== 'https:') return false;
		const h = u.hostname;
		return !(h === 'localhost' || h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.internal') || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(h) || h === '::1' || /^\[?f[cd]/i.test(h));
	} catch {
		return false;
	}
}

/** For administrators: the warning shown when a public install lets each account decide on two-factor. */
export async function twoFactorRisk(actor: Actor | null) {
	if (!actor || !actor.perms.has('admin.settings')) return false;
	return publicHttps() && (await getTwoFactorPolicy()) === 'per_account';
}

export async function updateChurch(actor: Actor | null, input: Partial<ChurchSettings>, opts: { allowLogo?: boolean } = {}) {
	const a = requireAny(actor, 'admin.settings');
	const before = await getChurch();
	// The logos are set only by their uploads, never by a settings form.
	const { logoKey: _ignored, paperLogoKey: _ignoredPaper, ...rest } = input as Partial<ChurchSettings>;
	void _ignored;
	void _ignoredPaper;
	const after = churchSettingsSchema.parse({ ...before, ...(opts.allowLogo ? input : rest) });
	const fields = (Object.keys(after) as (keyof ChurchSettings)[]).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
	await db.transaction(async (tx) => {
		await tx
			.insert(schema.setting)
			.values({ key: 'church', value: after })
			.onConflictDoUpdate({ target: schema.setting.key, set: { value: after, updatedAt: sql`now()` } });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'church', before, after, meta: { fields } });
	});
	return after;
}

// ---------------------------------------------------------------------------
// Sign-in security: the church-wide two-factor policy
// ---------------------------------------------------------------------------

export const securitySchema = z.object({ twoFactorPolicy: z.enum(TWO_FACTOR_POLICIES) });

export async function getSecurity(actor: Actor | null) {
	requireAny(actor, 'admin.settings', 'admin.users');
	return { twoFactorPolicy: await getTwoFactorPolicy() };
}

export async function updateSecurity(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const after = securitySchema.parse(input);
	// Do not let an administrator lock themselves out: a policy that covers them needs their own two-factor first.
	if (twoFactorRequiredFor(after.twoFactorPolicy, false, hasGivingPermission(a.perms)) && !a.twoFactorEnabled) {
		error(409, 'Turn on two-factor sign-in for your own account first (Settings), so this does not lock you out.');
	}
	const before = { twoFactorPolicy: await getTwoFactorPolicy() };
	await db.transaction(async (tx) => {
		await tx
			.insert(schema.setting)
			.values({ key: 'security', value: after })
			.onConflictDoUpdate({ target: schema.setting.key, set: { value: after, updatedAt: sql`now()` } });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'security', before, after });
	});
	clearTwoFactorPolicyCache();
	return after;
}

// ---------------------------------------------------------------------------
// Email (SMTP). The password is stored for sending but never returned or logged.
// ---------------------------------------------------------------------------

export const emailSchema = z.object({
	host: z.string().trim().max(200).default(''),
	port: z.coerce.number().int().min(1).max(65535).default(587),
	user: z.string().trim().max(200).default(''),
	/** Leave empty to keep the saved password. */
	password: z.string().max(500).optional(),
	clearPassword: z.boolean().optional(),
	from: z.string().trim().max(200).default(''),
	secure: z.boolean().default(false)
});

type StoredEmail = { host: string; port: number; user: string; password: string; from: string; secure: boolean };

async function storedEmail(): Promise<StoredEmail | null> {
	const [row] = await db.select().from(schema.setting).where(eq(schema.setting.key, 'email'));
	return (row?.value as StoredEmail | undefined) ?? null;
}

function publicEmail(s: StoredEmail | null) {
	return {
		host: s?.host ?? '',
		port: s?.port ?? 587,
		user: s?.user ?? '',
		from: s?.from ?? '',
		secure: s?.secure ?? false,
		passwordSet: Boolean(s?.password)
	};
}

export async function getEmailSettings(actor: Actor | null) {
	requireAny(actor, 'admin.settings');
	const effective = await resolveMailConfig();
	return { ...publicEmail(await storedEmail()), active: effective?.source ?? null };
}

export async function updateEmailSettings(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const data = emailSchema.parse(input);
	if (data.host && !/^[^\s@]+@[^\s@]+\.[^\s@]+$|<[^\s@]+@[^\s@]+\.[^\s@]+>$/.test(data.from)) {
		error(400, 'Enter the address mail is sent from, like office@yourchurch.org.');
	}
	const prev = await storedEmail();
	const password = data.clearPassword ? '' : data.password ? data.password : (prev?.password ?? '');
	const next: StoredEmail = { host: data.host, port: data.port, user: data.user, password, from: data.from, secure: data.secure };
	await db.transaction(async (tx) => {
		await tx
			.insert(schema.setting)
			.values({ key: 'email', value: next })
			.onConflictDoUpdate({ target: schema.setting.key, set: { value: next, updatedAt: sql`now()` } });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'email', before: publicEmail(prev), after: publicEmail(next) });
	});
	return publicEmail(next);
}

export async function sendTestEmail(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const { to } = z.object({ to: z.string().trim().email('Enter an email address to send the test to.') }).parse(input);
	if (!(await resolveMailConfig())) error(400, 'Save the email settings first.');
	const { sendEmail } = await import('../email/send');
	const r = await sendEmail({ key: 'test', to, now: true, causedBy: { userId: a.userId, name: a.name }, params: { name: a.name, url: config.baseUrl } });
	if (!r.ok) error(502, `The mail server did not accept the message: ${r.error}`);
	return { ok: true };
}
