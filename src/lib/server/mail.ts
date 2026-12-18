/**
 * Outgoing email. Settings come from Administration → Settings (stored in the database); the SMTP_*
 * environment variables are the fallback for installs that prefer them.
 */
import { eq } from 'drizzle-orm';
import { db, schema } from './db';
import { config } from './config';

export interface MailConfig {
	host: string;
	port: number;
	user: string;
	password: string;
	from: string;
	secure: boolean;
	source: 'settings' | 'environment';
}

export async function resolveMailConfig(): Promise<MailConfig | null> {
	const [row] = await db.select().from(schema.setting).where(eq(schema.setting.key, 'email'));
	const s = row?.value as Partial<MailConfig> | undefined;
	if (s?.host && s.from) {
		return { host: s.host, port: s.port ?? 587, user: s.user ?? '', password: s.password ?? '', from: s.from, secure: Boolean(s.secure), source: 'settings' };
	}
	if (config.smtp.configured) {
		return { host: config.smtp.host, port: config.smtp.port, user: config.smtp.user, password: config.smtp.pass, from: config.smtp.from, secure: config.smtp.secure, source: 'environment' };
	}
	return null;
}

export async function isMailConfigured() {
	return (await resolveMailConfig()) !== null;
}

/** Sends a plain-text email. Returns ok: false with a readable reason instead of throwing. */
export async function sendMailDetailed(msg: { to: string; subject: string; text: string }, override?: MailConfig | null): Promise<{ ok: boolean; error?: string }> {
	const c = override ?? (await resolveMailConfig());
	if (!c) return { ok: false, error: 'Email is not set up.' };
	const nodemailer = await import('nodemailer');
	const transport = nodemailer.createTransport({
		host: c.host,
		port: c.port,
		secure: c.secure,
		auth: c.user ? { user: c.user, pass: c.password } : undefined,
		connectionTimeout: 10_000,
		greetingTimeout: 10_000
	});
	try {
		await transport.sendMail({ from: c.from, ...msg });
		return { ok: true };
	} catch (e) {
		const error = (e as Error).message;
		console.error('[mail] send failed:', error);
		return { ok: false, error };
	}
}

export async function sendMail(msg: { to: string; subject: string; text: string }): Promise<boolean> {
	return (await sendMailDetailed(msg)).ok;
}
