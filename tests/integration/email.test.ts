/**
 * Email (emails.md): one branded layout for every email, a sent-mail log that never keeps a body or a
 * link, retries through the job queue, required emails that ignore the off switch, digests with a
 * narrow unsubscribe link, new-device and sign-in-problem notices, and invites.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readdir, readFile } from 'node:fs/promises';
import { anon, as, base, userOf } from '../helpers/session';
import { Client } from '../helpers/client';
import { one, q } from '../helpers/db';
import { fake, makePerson } from '../helpers/fixtures';

const MAIL_DIR = process.env.MAIL_CAPTURE_DIR ?? '/tmp/ms-mail';
type Mail = { to: string; from: string; replyTo: string | null; subject: string; text: string; html: string | null; headers: Record<string, string>; attachments: unknown[] };
let savedEmail: unknown = null;
let savedEmails: unknown = null;
let savedChurch: any = null;
const g = globalThis as unknown as { __msBoss?: unknown };

const addr = (tag: string) => `${fake(tag).toLowerCase().replace(/[^a-z0-9]/g, '')}@mail.example.org`;

async function mailTo(to: string, since: number, wait = 5000): Promise<Mail[]> {
	const end = Date.now() + wait;
	for (;;) {
		const found: Mail[] = [];
		for (const f of await readdir(MAIL_DIR).catch(() => [] as string[])) {
			if (Number(f.split('-')[0]) < since) continue;
			const m = JSON.parse(await readFile(`${MAIL_DIR}/${f}`, 'utf8').catch(() => '{}'));
			if (m.to === to) found.push(m);
		}
		if (found.length || Date.now() > end) return found;
		await new Promise((r) => setTimeout(r, 100));
	}
}

async function setMail(host: string, port = 587) {
	await q(`insert into setting (key, value) values ('email', $1::jsonb) on conflict (key) do update set value = excluded.value`, [JSON.stringify({ host, port, user: '', password: '', from: 'office@example.org', secure: false })]);
}

beforeAll(async () => {
	savedEmail = (await one(`select value from setting where key = 'email'`))?.value ?? null;
	savedEmails = (await one(`select value from setting where key = 'emails'`))?.value ?? null;
	savedChurch = (await one(`select value from setting where key = 'church'`))?.value ?? null;
	await setMail('smtp.email.test');
	await q(`update setting set value = value || '{"replyToEmail": "pastor-office@example.org"}'::jsonb where key = 'church'`);
});

afterAll(async () => {
	g.__msBoss = undefined;
	for (const [key, value] of [['email', savedEmail], ['emails', savedEmails], ['church', savedChurch]] as const) {
		if (value === null) await q(`delete from setting where key = $1`, [key]);
		else await q(`update setting set value = $2::jsonb where key = $1`, [key, JSON.stringify(value)]);
	}
});

describe('the invite and the sent-mail log', () => {
	it('emails a new user without a password, in the church layout, and logs it without the link', async () => {
		const admin = await as('administrator');
		const email = addr('invite');
		const since = Date.now();
		const r = await admin.post('/api/v1/users', { name: 'Ivy Invitee', email, roleKeys: ['clerk', 'treasurer'] });
		expect(r.status).toBe(201);
		expect(r.body.invited).toBe(true);
		const [m] = await mailTo(email, since);
		const church = (await one(`select value->>'name' as name from setting where key = 'church'`)).name;
		const adminName = (await one(`select name from "user" where id = $1`, [userOf('administrator').id])).name;
		expect(m.subject).toBe(`${adminName} added you to ${church}'s MannaScript`);
		expect(m.from).toBe(`${church} <office@example.org>`);
		expect(m.replyTo).toBe('pastor-office@example.org');
		expect(m.text).toContain('as a Clerk and Treasurer.');
		expect(m.text).toContain('The link works once and expires in 48 hours.');
		expect(m.text).toContain(r.body.resetLink);
		expect(m.html).toContain('Set your password');
		expect(m.html).toContain(r.body.resetLink);

		const row = await one(`select * from email_log where "to" = $1`, [email]);
		expect(row).toMatchObject({ email_key: 'invite', status: 'sent', attempts: 1, caused_by_name: adminName });
		const token = r.body.resetLink.split('/').pop();
		expect(JSON.stringify(row)).not.toContain(token);
		expect(JSON.stringify(row)).not.toContain('reset-password');

		const sent = await admin.get('/api/v1/settings/email/sent');
		expect(sent.status).toBe(200);
		expect(sent.body.rows.find((x: any) => x.to === email)).toMatchObject({ label: 'Invite', status: 'sent' });
		expect(JSON.stringify(sent.body)).not.toContain(token);
		expect((await (await as('clerk')).get('/api/v1/settings/email/sent')).status).toBe(403);

		// The invite is pending until used, and shows as expired once its link runs out.
		const id = r.body.user.id;
		expect((await admin.get('/api/v1/users/invites')).body[id].state).toBe('pending');
		await q(`update password_reset_token set expires_at = now() - interval '1 minute' where user_id = $1`, [id]);
		expect((await admin.get('/api/v1/users/invites')).body[id].state).toBe('expired');
		const again = await admin.post(`/api/v1/users/${id}/invite`);
		expect(again.status).toBe(201);
		expect(again.body).toMatchObject({ emailed: true, invite: true });
		expect((await admin.get('/api/v1/users/invites')).body[id].state).toBe('pending');
	});

	it('sends the password link, with an edited subject, and access changed when roles change', async () => {
		const admin = await as('administrator');
		const email = addr('pw');
		const u = (await admin.post('/api/v1/users', { name: 'Paul Password', email, password: 'a-long-password-1', roleKeys: ['clerk'] })).body.user;
		await q(`insert into audit_log (user_id, user_name, action, entity, entity_id, meta) values ($1, 'Paul Password', 'sign_in', 'session', $1, '{}')`, [u.id]);
		expect((await admin.patch('/api/v1/settings/email/templates/password_link', { subject: 'A new password for {name} at {church}' })).status).toBe(200);
		expect((await admin.patch('/api/v1/settings/email/templates/password_link', { subject: 'Hello {nobody}' })).status).toBe(400);
		let since = Date.now();
		expect((await admin.post(`/api/v1/users/${u.id}/reset-link`)).body.emailed).toBe(true);
		const [m] = await mailTo(email, since);
		expect(m.subject).toMatch(/^A new password for Paul Password at /);
		expect(m.text).toContain("If you didn't ask for this, you can ignore it.");
		await admin.patch('/api/v1/settings/email/templates/password_link', { subject: '' });

		since = Date.now();
		expect((await admin.patch(`/api/v1/users/${u.id}`, { roleKeys: ['clerk', 'deacon'] })).status).toBe(200);
		const [ac] = await mailTo(email, since);
		expect(ac.subject).toMatch(/^Your access to .*'s MannaScript changed$/);
		expect(ac.text).toMatch(/Your roles now: Clerk and Deacon\b/);
	});
});

describe('switches', () => {
	it('required emails ignore the off switch; optional ones follow it', async () => {
		const admin = await as('administrator');
		expect((await admin.patch('/api/v1/settings/email/templates/invite', { enabled: false })).status).toBe(400);
		// Even if the setting says off (say, from an old version), a required email still goes.
		await q(`insert into setting (key, value) values ('emails', $1::jsonb) on conflict (key) do update set value = excluded.value`, [JSON.stringify({ templates: { password_link: { enabled: false }, visit_assigned: { enabled: false } } })]);
		const { sendEmail } = await import('../../src/lib/server/email/send');
		const to = addr('switch');
		expect((await sendEmail({ key: 'password_link', to, params: { name: 'X', url: 'https://example.org/x', expiresHours: 48 } })).status).toBe('sent');
		expect((await sendEmail({ key: 'visit_assigned', to, params: { name: 'X', items: [{ person: 'Y', step: null }], url: null } })).status).toBe('off');
		expect((await admin.patch('/api/v1/settings/email/templates/visit_assigned', { enabled: true })).status).toBe(200);
		expect((await sendEmail({ key: 'visit_assigned', to, params: { name: 'X', items: [{ person: 'Y', step: null }], url: null } })).status).toBe('sent');
		const cat = await admin.get('/api/v1/settings/email/templates');
		expect(cat.body.emails.find((e: any) => e.key === 'invite')).toMatchObject({ required: true, on: true });
		expect(cat.body.emails.find((e: any) => e.key === 'test')).toBeUndefined();
	});

	it('previews every email with sample content', async () => {
		const admin = await as('administrator');
		const cat = await admin.get('/api/v1/settings/email/templates');
		for (const e of cat.body.emails) {
			const r = await admin.fetch(`/api/v1/settings/email/templates/${e.key}/preview`);
			expect(r.status, e.key).toBe(200);
			const html = await r.text();
			expect(html, e.key).toContain('<!DOCTYPE html>');
			expect(html, e.key).not.toMatch(/undefined|\{[a-zA-Z]+\}/);
		}
	});
});

describe('retries', () => {
	it('tries a failing mail server three times, then marks the email failed', async () => {
		// A closed port on this machine: refused at once, no network.
		await setMail('127.0.0.1', 1);
		const sent: { id: string; sealed: string }[] = [];
		g.__msBoss = { send: async (_name: string, data: { id: string; sealed: string }) => (sent.push(data), 'job') };
		try {
			const { sendEmail, deliverQueued } = await import('../../src/lib/server/email/send');
			const to = addr('retry');
			const r = await sendEmail({ key: 'password_link', to, params: { name: 'Rita Retry', url: 'https://example.org/reset-password/SECRET-TOKEN-123', expiresHours: 48 } });
			expect(r.status).toBe('queued');
			expect(sent).toHaveLength(1);
			// The job holds the message sealed: no link in the clear.
			expect(sent[0].sealed).not.toContain('SECRET-TOKEN-123');
			await expect(deliverQueued(sent[0])).rejects.toThrow(/try again/);
			expect(await one(`select status, attempts from email_log where id = $1`, [r.logId])).toMatchObject({ status: 'retrying', attempts: 1 });
			await expect(deliverQueued(sent[0])).rejects.toThrow(/try again/);
			await deliverQueued(sent[0]);
			const row = await one(`select * from email_log where id = $1`, [r.logId]);
			expect(row).toMatchObject({ status: 'failed', attempts: 3 });
			expect(row.error).toBeTruthy();
			expect(JSON.stringify(row)).not.toContain('SECRET-TOKEN-123');
			// A finished job is not tried again.
			await deliverQueued(sent[0]);
			expect((await one(`select attempts from email_log where id = $1`, [r.logId])).attempts).toBe(3);
		} finally {
			g.__msBoss = undefined;
			await setMail('smtp.email.test');
		}
	});
});

describe('security notices', () => {
	it('detects a new device: a browser and network not seen in 90 days, never the first sign-in', async () => {
		const { isNewDevice } = await import('../../src/lib/server/email/notices');
		const id = `t-${fake('u').toLowerCase().replace(/[^a-z0-9]/g, '')}`;
		expect(await isNewDevice(id, 'Chrome on Windows', '203.0.113')).toBe(false);
		await q(`insert into audit_log (user_id, action, entity, meta) values ($1, 'sign_in', 'session', '{"device": "Chrome on Windows", "ipRange": "203.0.113"}')`, [id]);
		expect(await isNewDevice(id, 'Chrome on Windows', '203.0.113')).toBe(false);
		expect(await isNewDevice(id, 'Safari on iPhone', '203.0.113')).toBe(true);
		expect(await isNewDevice(id, 'Chrome on Windows', '198.51.100')).toBe(true);
		const old = `${id}-old`;
		await q(`insert into audit_log (user_id, action, entity, meta, at) values ($1, 'sign_in', 'session', '{"device": "Chrome on Windows", "ipRange": "203.0.113"}', now() - interval '100 days')`, [old]);
		expect(await isNewDevice(old, 'Chrome on Windows', '203.0.113')).toBe(true);
	});

	it('emails the user after a sign-in from a new device', async () => {
		const admin = await as('administrator');
		const email = addr('device');
		await admin.post('/api/v1/users', { name: 'Dee Device', email, password: 'a-long-password-2', roleKeys: ['clerk'] });
		const signIn = (ua: string) =>
			new Client(base()).fetch('/sign-in', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html', 'user-agent': ua }, body: new URLSearchParams({ email, password: 'a-long-password-2', next: '/' }).toString() });
		const since = Date.now();
		expect((await signIn('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36')).status).toBe(303);
		expect((await signIn('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36')).status).toBe(303);
		expect(await mailTo(email, since, 1500)).toHaveLength(0);
		expect((await signIn('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1')).status).toBe(303);
		const [m] = await mailTo(email, since);
		expect(m.subject).toBe('New sign-in to your MannaScript account');
		expect(m.text).toContain('Safari on iPhone');
		expect(m.text).toContain("If this wasn't you, contact the church office.");
		expect(m.text).not.toMatch(/https?:\/\//);
	});

	it('emails administrators on the tenth failed sign-in for one account in an hour, once', async () => {
		const admin = await as('administrator');
		const email = addr('fail');
		await admin.post('/api/v1/users', { name: 'Fay Failing', email, password: 'a-long-password-3', roleKeys: [] });
		const { checkSignInProblems } = await import('../../src/lib/server/email/notices');
		const adminEmail = userOf('administrator').email;
		for (let i = 0; i < 9; i++) await q(`insert into audit_log (action, entity, meta, ip) values ('sign_in_failed', 'session', $1::jsonb, '198.51.100.7')`, [JSON.stringify({ email, reason: 'bad_password' })]);
		let since = Date.now();
		await checkSignInProblems(email);
		expect((await mailTo(adminEmail, since, 800)).filter((m) => m.subject.includes(email))).toHaveLength(0);
		await q(`insert into audit_log (action, entity, meta, ip) values ('sign_in_failed', 'session', $1::jsonb, '198.51.100.7')`, [JSON.stringify({ email, reason: 'bad_password' })]);
		since = Date.now();
		await checkSignInProblems(email);
		const got = (await mailTo(adminEmail, since)).filter((m) => m.subject.includes(email));
		expect(got).toHaveLength(1);
		expect(got[0].subject).toBe(`MannaScript: many failed sign-ins for ${email}`);
		expect(got[0].text).toContain('Fay Failing');
		await q(`insert into audit_log (action, entity, meta) values ('sign_in_failed', 'session', $1::jsonb)`, [JSON.stringify({ email })]);
		since = Date.now();
		await checkSignInProblems(email);
		expect((await mailTo(adminEmail, since, 800)).filter((m) => m.subject.includes(email))).toHaveLength(0);
	});
});

describe('digests', () => {
	it('the unsubscribe link stops that digest for that person only', async () => {
		const admin = await as('administrator');
		const { unsubscribeToken, unsubscribeUrl } = await import('../../src/lib/server/email/unsubscribe');
		const { sendEmail } = await import('../../src/lib/server/email/send');
		const p = await makePerson({ email: addr('digest') });
		const recipient = `person:${p.id}`;
		const to = (await one(`select email from person where id = $1`, [p.id])).email;
		const params = { name: 'Dan', items: [{ person: 'Sam Visitor', step: 'Visit', due: '2026-12-21', overdue: false }], url: null };
		const since = Date.now();
		expect((await sendEmail({ key: 'follow_ups_due', to, recipient, params })).status).toBe('sent');
		const [m] = await mailTo(to, since);
		const url = unsubscribeUrl(recipient, 'follow_ups_due');
		expect(m.text).toContain(`Stop these emails: ${url}`);
		expect(m.headers['List-Unsubscribe']).toBe(`<${url}>`);

		// (In this test process Vite sets BASE_URL to "/", so build the path from the token.)
		const path = `/unsubscribe/${unsubscribeToken(recipient, 'follow_ups_due')}`;
		expect(url.endsWith(path)).toBe(true);
		const page = await anon().fetch(path, { headers: { accept: 'text/html' } });
		expect(page.status).toBe(200);
		expect(await page.text()).toContain('Stop these emails?');
		// Opening the link changed nothing.
		expect(await one(`select * from email_opt_out where recipient = $1`, [recipient])).toBeUndefined();
		const done = await anon().form(path, {});
		expect(done.status).toBe(200);
		expect(await done.text()).toContain("You're unsubscribed");
		expect(await one(`select email_key from email_opt_out where recipient = $1`, [recipient])).toMatchObject({ email_key: 'follow_ups_due' });
		expect((await sendEmail({ key: 'follow_ups_due', to, recipient, params })).status).toBe('opted_out');
		// Another digest still comes.
		await admin.patch('/api/v1/settings/email/templates/weekly_summary', { enabled: true });
		const summary = { name: 'Dan', sunday: 'December 20', services: [], visitors: [], salvations: [], baptisms: [], overdue: 0, birthdays: [], anniversaries: [], url: 'https://example.org/' };
		expect((await sendEmail({ key: 'weekly_summary', to, recipient, params: summary })).status).toBe('sent');
		await admin.patch('/api/v1/settings/email/templates/weekly_summary', { enabled: false });
		// A changed token is refused.
		expect((await anon().fetch(path.slice(0, -3) + 'abc', { headers: { accept: 'text/html' } })).status).toBe(404);
	});

	it('My account turns a digest off for me', async () => {
		const v = await as('visitation');
		const list = await v.get('/api/v1/me/digests');
		expect(list.body.find((d: any) => d.key === 'follow_ups_due')).toMatchObject({ mine: true });
		expect((await v.put('/api/v1/me/digests', { key: 'invite', on: false })).status).toBe(400);
		expect((await v.put('/api/v1/me/digests', { key: 'follow_ups_due', on: false })).status).toBe(200);
		expect((await v.get('/api/v1/me/digests')).body.find((d: any) => d.key === 'follow_ups_due')).toMatchObject({ mine: false });
		await v.put('/api/v1/me/digests', { key: 'follow_ups_due', on: true });
	});

	it('batches "You\'ve been assigned a visit" per worker', async () => {
		await q(`delete from setting where key = 'emails'`);
		const queued: { name: string; data: any; opts: any }[] = [];
		g.__msBoss = { send: async (name: string, data: unknown, opts: unknown) => (queued.push({ name, data, opts }), 'job') };
		try {
			const { noteAssignments, flushAssignmentNotices } = await import('../../src/lib/server/email/digests');
			const { db } = await import('../../src/lib/server/db');
			const workerEmail = addr('worker');
			const worker = await makePerson({ firstName: 'Wanda', email: workerEmail });
			const a = await makePerson({ firstName: 'Alpha', nonMemberStatus: 'visitor' });
			const b = await makePerson({ firstName: 'Bravo', nonMemberStatus: 'visitor' });
			await q(`update person set follow_up_person_id = $1 where id = any($2::uuid[])`, [worker.id, [a.id, b.id]]);
			await noteAssignments(db, worker.id, [a.id], 'Visit this week', null);
			await noteAssignments(db, worker.id, [b.id], 'Call', null);
			// Assigning yourself sends nothing.
			await noteAssignments(db, worker.id, [b.id], 'Call', worker.id);
			expect(queued.map((x) => [x.name, x.data.workerPersonId, x.opts.startAfter])).toEqual([
				['assignment-notices', worker.id, 600],
				['assignment-notices', worker.id, 600]
			]);
			// The job runner calls the flush; the email itself is then sent at once (no queue here).
			g.__msBoss = undefined;
			const since = Date.now();
			expect(await flushAssignmentNotices(worker.id)).toEqual({ sent: true });
			expect(await flushAssignmentNotices(worker.id)).toEqual({ sent: false });
			const mails = await mailTo(workerEmail, since);
			expect(mails).toHaveLength(1);
			expect(mails[0].subject).toBe("You've been assigned 2 visits");
			expect(mails[0].text).toMatch(/Alpha .*: Visit this week/);
			expect(mails[0].text).toMatch(/Bravo .*: Call/);
			expect(mails[0].text).toContain('The visitation leader will send you a link');
		} finally {
			g.__msBoss = undefined;
		}
	});
});

describe('Settings, Email', () => {
	it('sends a test email in the layout, and records it', async () => {
		const admin = await as('administrator');
		const me = userOf('administrator').email;
		const since = Date.now();
		expect((await admin.post('/api/v1/settings/email/test', { to: me })).status).toBe(200);
		const m = (await mailTo(me, since)).find((x) => x.subject === 'MannaScript test email')!;
		expect(m.html).toContain('<!DOCTYPE html>');
		expect(m.text).toContain('If you can read this, email is working.');
		const row = await one(`select * from email_log where "to" = $1 and email_key = 'test' order by created_at desc limit 1`, [me]);
		expect(row).toMatchObject({ status: 'sent' });
	});

	it('checks SPF, DKIM and DMARC with the DNS answers it is given', async () => {
		const { checkDeliverability } = await import('../../src/lib/server/email/admin');
		const { systemActor } = await import('../../src/lib/server/actor');
		const answers: Record<string, string[][]> = {
			'example.org': [['v=spf1 include:_spf.example.net ~all']],
			'_dmarc.example.org': [['v=DMARC1; p=none']]
		};
		const r = await checkDeliverability(systemActor(['admin.settings']), { resolveTxt: async (n) => answers[n] ?? Promise.reject(new Error('ENOTFOUND')) });
		expect(r.domain).toBe('example.org');
		expect(r.checks.map((c) => [c.name, c.found])).toEqual([['SPF', true], ['DKIM', false], ['DMARC', true]]);
	});
});

describe('the Users page and the emails together', () => {
	it('an administrator resetting two-factor sends the user a security notice', async () => {
		const admin = await as('administrator');
		const email = addr('reset2fa');
		const r = await admin.post('/api/v1/users', { name: 'Rhea Resetting', email, password: 'reset-2fa-password-1', roleKeys: ['deacon'] });
		expect(r.status).toBe(201);
		const id = r.body.user.id as string;
		await q(`update "user" set two_factor_enabled = true where id = $1`, [id]);
		const since = Date.now();
		expect((await admin.del(`/api/v1/users/${id}/two-factor`)).status).toBe(200);
		const [m] = await mailTo(email, since);
		expect(m, 'security notice sent').toBeTruthy();
		expect(m.text).toContain('reset by an administrator');
		expect(m.text).toContain('contact the church office');
	});

	it('the list says Invite expired once the invite ran out, and Send a new invite emails a fresh one', async () => {
		const admin = await as('administrator');
		const email = addr('expired');
		const r = await admin.post('/api/v1/users', { name: 'Ezra Expired', email, roleKeys: ['clerk'] });
		expect(r.status).toBe(201);
		const id = r.body.user.id as string;
		await q(`update password_reset_token set expires_at = now() - interval '1 minute' where user_id = $1`, [id]);
		const { listUsersForPage } = await import('../../src/lib/server/userAdmin');
		const { loadActor } = await import('../../src/lib/server/actor');
		const row = async () => (await listUsersForPage(await loadActor(userOf('administrator').id))).users.find((u) => u.id === id)!;
		expect((await row()).invite).toBe('expired');
		expect((await row()).lastActive).toBe('Invite expired');
		const since = Date.now();
		const sent = await admin.post(`/api/v1/users/${id}/invite`, {});
		expect(sent.status).toBe(201);
		expect(sent.body.invite).toBe(true);
		const mails = await mailTo(email, since);
		expect(mails.length).toBe(1);
		expect((await row()).invite).toBe('pending');
		expect((await row()).lastActive).toBe('Invite not used');
	});
});
