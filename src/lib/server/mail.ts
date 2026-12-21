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

export interface MailMessage {
	to: string;
	subject: string;
	text: string;
	/** The branded HTML version (src/lib/server/email). */
	html?: string;
	/** The display name for the From address, such as the church's name. */
	fromName?: string;
	replyTo?: string;
	headers?: Record<string, string>;
	/** cid is set for the inline logo. */
	attachments?: { filename: string; content: Buffer; contentType?: string; cid?: string }[];
}

/** The bare address from "office@example.org" or "Office <office@example.org>". */
export function fromAddress(from: string) {
	return /<([^<>\s]+@[^<>\s]+)>/.exec(from)?.[1] ?? from.trim();
}

/**
 * Tests only: with MAIL_CAPTURE_DIR set and a mail server whose name ends in .test (a reserved name that
 * never resolves), messages are written there as JSON instead of being sent. Email must still be set up
 * in Settings, so "is email set up?" behaves exactly as in production.
 */
async function capture(dir: string, msg: MailMessage & { from?: string }) {
	const { mkdir, writeFile } = await import('node:fs/promises');
	const path = await import('node:path');
	const { randomUUID } = await import('node:crypto');
	await mkdir(dir, { recursive: true });
	const record = {
		to: msg.to,
		from: msg.fromName ? `${msg.fromName} <${fromAddress(msg.from ?? '')}>` : (msg.from ?? ''),
		replyTo: msg.replyTo ?? null,
		subject: msg.subject,
		text: msg.text,
		html: msg.html ?? null,
		headers: msg.headers ?? {},
		inline: (msg.attachments ?? []).filter((a) => a.cid).length,
		attachments: (msg.attachments ?? []).filter((a) => !a.cid).map((a) => ({ filename: a.filename, size: a.content.length, pdf: a.content.subarray(0, 5).toString() === '%PDF-' }))
	};
	await writeFile(path.join(dir, `${Date.now()}-${randomUUID()}.json`), JSON.stringify(record));
}

/**
 * Hands one message to the mail server. Returns ok: false with a readable reason instead of throwing.
 * Everything else should send through src/lib/server/email (templates, the sent-mail log, retries).
 */
export async function sendMailDetailed(msg: MailMessage, override?: MailConfig | null): Promise<{ ok: boolean; error?: string }> {
	const c = override ?? (await resolveMailConfig());
	if (!c) return { ok: false, error: 'Email is not set up.' };
	if (process.env.MAIL_CAPTURE_DIR && process.env.NODE_ENV !== 'production' && c.host.endsWith('.test')) {
		if (msg.to.endsWith('.invalid')) return { ok: false, error: 'Recipient address rejected (test).' };
		await capture(process.env.MAIL_CAPTURE_DIR, { ...msg, from: c.from });
		return { ok: true };
	}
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
		const { fromName, ...rest } = msg;
		await transport.sendMail({ ...rest, from: fromName ? { name: fromName, address: fromAddress(c.from) } : c.from });
		return { ok: true };
	} catch (e) {
		const error = (e as Error).message;
		console.error('[mail] send failed:', error);
		return { ok: false, error };
	}
}

