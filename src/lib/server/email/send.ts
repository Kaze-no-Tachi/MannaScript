/**
 * Sending: every email goes through here. It renders the template in the church's layout, writes a row
 * to the sent-mail log (never the body, never a link), and hands the message to pg-boss, which tries
 * three times over about 15 minutes so a slow mail server never fails a page.
 *
 * The message waits in the pg-boss job sealed with a key derived from AUTH_SECRET (it can hold a password
 * link or a statement PDF), and pg-boss deletes the job an hour after it finishes.
 *
 * Without the job runner (JOBS_ENABLED=false, as in tests), the message is sent at once, one try.
 * Callers that show the result straight away (the test email, a statement) ask for now: true.
 */
import { eq, sql } from 'drizzle-orm';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { db, schema } from '../db';
import { config } from '../config';
import { isMailConfigured, sendMailDetailed, type MailMessage } from '../mail';
import { emailDef } from './catalog';
import { renderEmail } from './define';
import { loadBrand } from './brand';
import { emailPrefs, isOn, isOptedOut, unsubscribeUrl } from './prefs';

export const EMAIL_QUEUE = 'email';
export const MAX_ATTEMPTS = 3;

/** The running pg-boss instance, when there is one (src/lib/server/jobs.ts). */
interface Queue {
	send(name: string, data: object, options?: object): Promise<string | null>;
}
const g = globalThis as unknown as { __msBoss?: Queue };
export const jobQueue = (): Queue | null => g.__msBoss ?? null;

export interface SendInput<P> {
	key: string;
	to: string;
	params: P;
	/** user:<id> or person:<id>: needed for digests (the opt-out and unsubscribe link). */
	recipient?: string | null;
	/** Who caused it, for the log. Null for the system. */
	causedBy?: { userId: string | null; name: string } | null;
	attachments?: { filename: string; content: Buffer; contentType?: string }[];
	/** Send now and report the result (the test email, statements). */
	now?: boolean;
}

export type SendResult = { ok: boolean; status: 'queued' | 'sent' | 'failed' | 'off' | 'opted_out' | 'no_mail'; error?: string; logId?: string };

// ---------------------------------------------------------------------------
// Sealing the message for the job queue
// ---------------------------------------------------------------------------

function sealKey() {
	return createHash('sha256').update('mannascript email job\0' + config.authSecret).digest();
}

type Wire = Omit<MailMessage, 'attachments'> & { attachments?: { filename: string; content: string; contentType?: string; cid?: string }[] };

export function sealMessage(msg: MailMessage) {
	const wire: Wire = { ...msg, attachments: msg.attachments?.map((a) => ({ ...a, content: a.content.toString('base64') })) };
	const iv = randomBytes(12);
	const c = createCipheriv('aes-256-gcm', sealKey(), iv);
	const body = Buffer.concat([c.update(JSON.stringify(wire), 'utf8'), c.final()]);
	return [iv, c.getAuthTag(), body].map((b) => b.toString('base64')).join('.');
}

export function openMessage(sealed: string): MailMessage | null {
	try {
		const [iv, tag, body] = sealed.split('.').map((x) => Buffer.from(x, 'base64'));
		const d = createDecipheriv('aes-256-gcm', sealKey(), iv);
		d.setAuthTag(tag);
		const wire = JSON.parse(Buffer.concat([d.update(body), d.final()]).toString('utf8')) as Wire;
		return { ...wire, attachments: wire.attachments?.map((a) => ({ ...a, content: Buffer.from(a.content, 'base64') })) };
	} catch {
		return null;
	}
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

/** Renders one email for a recipient, with the church's branding (no sending, no log). */
export async function composeEmail<P>(input: Pick<SendInput<P>, 'key' | 'to' | 'params' | 'recipient' | 'attachments'>): Promise<MailMessage> {
	const def = emailDef(input.key);
	const prefs = await emailPrefs();
	const { brand, logo, replyTo } = await loadBrand();
	const unsub = def.digest && input.recipient ? unsubscribeUrl(input.recipient, def.key) : undefined;
	const r = renderEmail(def, input.params, brand, prefs.templates[def.key], { unsubscribeUrl: unsub });
	return {
		to: input.to,
		subject: r.subject,
		text: r.text,
		html: r.html,
		fromName: brand.name,
		replyTo: replyTo ?? undefined,
		headers: unsub ? { 'List-Unsubscribe': `<${unsub}>` } : undefined,
		attachments: [...(logo ? [{ filename: 'logo.png', content: logo, contentType: 'image/png', cid: 'logo' }] : []), ...(input.attachments ?? [])]
	};
}

export async function sendEmail<P>(input: SendInput<P>): Promise<SendResult> {
	const def = emailDef(input.key);
	if (!(await isMailConfigured())) return { ok: false, status: 'no_mail', error: 'Email is not set up.' };
	if (!isOn(def, await emailPrefs())) return { ok: false, status: 'off' };
	if (def.digest && input.recipient && (await isOptedOut(input.recipient, def.key))) return { ok: false, status: 'opted_out' };
	const msg = await composeEmail(input);
	const [log] = await db
		.insert(schema.emailLog)
		.values({ to: input.to, emailKey: def.key, subject: msg.subject.slice(0, 300), causedByUserId: input.causedBy?.userId || null, causedByName: input.causedBy?.name ?? null, recipient: input.recipient ?? null })
		.returning({ id: schema.emailLog.id });
	const queue = jobQueue();
	if (queue && !input.now) {
		await queue.send(EMAIL_QUEUE, { id: log.id, sealed: sealMessage(msg) });
		return { ok: true, status: 'queued', logId: log.id };
	}
	const r = await attempt(log.id, msg, true);
	return { ok: r.ok, status: r.ok ? 'sent' : 'failed', error: r.error, logId: log.id };
}

/** One try. Records the outcome; final says whether a failure is the last try. */
async function attempt(id: string, msg: MailMessage, final: boolean) {
	const r = await sendMailDetailed(msg);
	await db
		.update(schema.emailLog)
		.set(r.ok ? { status: 'sent', sentAt: new Date(), attempts: sql`${schema.emailLog.attempts} + 1`, error: null } : { status: final ? 'failed' : 'retrying', attempts: sql`${schema.emailLog.attempts} + 1`, error: (r.error ?? 'Not sent.').slice(0, 500) })
		.where(eq(schema.emailLog.id, id));
	return r;
}

/**
 * The job runner's handler: one try at a queued email. Throws when it should be tried again, so pg-boss
 * retries it (3 tries in all, about 15 minutes apart in total).
 */
export async function deliverQueued(data: { id: string; sealed: string }) {
	const [log] = await db.select().from(schema.emailLog).where(eq(schema.emailLog.id, data.id));
	if (!log || log.status === 'sent' || log.status === 'failed') return;
	const msg = openMessage(data.sealed);
	if (!msg) {
		await db.update(schema.emailLog).set({ status: 'failed', error: 'The message could not be opened (was AUTH_SECRET changed?).' }).where(eq(schema.emailLog.id, data.id));
		return;
	}
	const final = log.attempts + 1 >= MAX_ATTEMPTS;
	const r = await attempt(data.id, msg, final);
	if (!r.ok && !final) throw new Error(`mail not sent, will try again: ${r.error}`);
}

/** Queue options: 3 tries, the second after 5 minutes and the third about 10 minutes later. */
export const EMAIL_QUEUE_OPTIONS = { retryLimit: MAX_ATTEMPTS - 1, retryDelay: 300, retryBackoff: true, retryDelayMax: 600, deleteAfterSeconds: 3600 };
