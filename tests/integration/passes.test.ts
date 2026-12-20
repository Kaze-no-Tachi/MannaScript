/**
 * Passes (passes.md): a phone signed in once by an emailed link (or an in-person QR code) for an usher
 * or teacher. The email form answers the same whatever is typed and sends only to job holders, within
 * the rate limits; links work once for 15 minutes; a pass opens only its own job, only in service hours,
 * and nothing else in MannaScript; revoking, leaving the church book or a third phone stops it at once;
 * tokens are never stored or logged in plain text.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { readdir, readFile } from 'node:fs/promises';
import { as, base } from '../helpers/session';
import { Client } from '../helpers/client';
import { auditSince, maxAuditId, one, q } from '../helpers/db';
import { addEvent, fake, makePerson } from '../helpers/fixtures';

const MAIL_DIR = process.env.MAIL_CAPTURE_DIR ?? '/tmp/ms-mail';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const SAME_ANSWER = 'If that email belongs to an usher or teacher here, a link is on its way. It works for 15 minutes.';
let savedEmail: unknown = null;
let savedPasses: unknown = null;
const added: string[] = [];

const html = { accept: 'text/html' };
const emailOf = (tag: string) => `${fake(tag).toLowerCase().replace(/[^a-z0-9]/g, '')}@pass.example.org`;

/** A phone: its own cookie jar and an iPhone user agent. */
function phone() {
	return new Client(base());
}
async function page(c: Client, path: string) {
	const res = await c.fetch(path, { headers: { ...html, 'user-agent': IPHONE } });
	return { res, status: res.status, body: await res.text() };
}
/** "Send me a link", as SvelteKit's enhanced form posts it (the JSON answer). */
async function ask(email: string) {
	const res = await phone().fetch('/pass?/send', {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', 'x-sveltekit-action': 'true', 'user-agent': IPHONE },
		body: new URLSearchParams({ email }).toString()
	});
	return { status: res.status, body: await res.text() };
}
/** "Use this phone" on a setup link. */
async function useLink(c: Client, token: string) {
	return c.fetch(`/pass/in/${token}?/use`, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded', ...html, 'user-agent': IPHONE },
		body: ''
	});
}
async function inPersonLink(personId: string) {
	const r = await (await as('administrator')).post(`/api/v1/people/${personId}/pass-link`);
	expect(r.status, JSON.stringify(r.body)).toBe(201);
	return { token: new URL(r.body.url).pathname.split('/pass/in/')[1], ...r.body } as { token: string; url: string; qr: string; expiresAt: string };
}
/** A phone set up for this person, by an in-person link. */
async function setUp(personId: string) {
	const { token } = await inPersonLink(personId);
	const c = phone();
	const r = await useLink(c, token);
	expect(r.status).toBe(303);
	expect(r.headers.get('location')).toBe('/pass');
	return { c, cookie: c.jar.get('ms_pass')!, linkToken: token };
}
async function mailTo(to: string, since: number, wait = 5000): Promise<{ to: string; subject: string; text: string }[]> {
	const end = Date.now() + wait;
	for (;;) {
		const found: { to: string; subject: string; text: string }[] = [];
		for (const f of await readdir(MAIL_DIR).catch(() => [] as string[])) {
			if (Number(f.split('-')[0]) < since) continue;
			const m = JSON.parse(await readFile(`${MAIL_DIR}/${f}`, 'utf8').catch(() => '{}'));
			if (m.to === to) found.push(m);
		}
		if (found.length || Date.now() > end) return found;
		await new Promise((r) => setTimeout(r, 100));
	}
}
async function usher(fields: Record<string, unknown> = {}) {
	const p = await makePerson({ firstName: 'Usher', ...fields });
	expect((await (await as('administrator')).put(`/api/v1/people/${p.id}/usher`, { usher: true })).status).toBe(200);
	return p;
}
async function classWith(personId: string, extra = '') {
	const [c] = await q(`insert into "group" (name, kind, takes_attendance) values ($1, 'class', true) returning id`, [fake('Class')]);
	await q(`insert into group_member (group_id, person_id, role${extra ? ', substitute, joined_on, left_on' : ''}) values ($1, $2, ${extra || "'leader'"})`, [c.id, personId]);
	return c.id as string;
}
/** Only services at this moment (open) or twelve hours away (closed). */
async function servicesAt(offsetHours: number) {
	await q(`update service set active = false where id <> all($1::uuid[])`, [added]);
	await q(`delete from service where id = any($1::uuid[])`, [added]);
	added.length = 0;
	const t = new Date(Date.now() + offsetHours * 3_600_000);
	const hhmm = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
	const [s] = await q(`insert into service (name, weekday, time, sort_order) values ('Test service', $1, $2, 99) returning id`, [t.getDay(), hhmm]);
	added.push(s.id);
}

beforeAll(async () => {
	savedEmail = (await one(`select value from setting where key = 'email'`))?.value ?? null;
	savedPasses = (await one(`select value from setting where key = 'passes'`))?.value ?? null;
	const admin = await as('administrator');
	expect((await admin.patch('/api/v1/settings/email', { host: 'smtp.passes.test', from: 'office@example.org' })).status).toBe(200);
	expect((await admin.patch('/api/v1/settings/passes', { minutesBefore: 90, minutesAfter: 180 })).status).toBe(200);
	await servicesAt(0);
});

// Each test starts with fresh hourly limits (they count emails sent in the last hour, from any test here).
beforeEach(async () => {
	await q(`update pass_login set created_at = created_at - interval '2 hours'`);
});

afterAll(async () => {
	await q(`delete from service where id = any($1::uuid[])`, [added]);
	await q(`update service set active = true where name in ('Sunday school', 'Sunday morning', 'Sunday evening', 'Wednesday evening')`);
	for (const [key, value] of [['email', savedEmail], ['passes', savedPasses]] as const) {
		if (value === null) await q(`delete from setting where key = $1`, [key]);
		else await q(`update setting set value = $2 where key = $1`, [key, JSON.stringify(value)]);
	}
});

describe('asking for a link by email', () => {
	it('answers the same whatever is typed, and sends only to a living member or attender who ushers or teaches', async () => {
		const since = Date.now();
		const usherEmail = emailOf('u');
		const u = await usher({ email: usherEmail.toUpperCase() });
		const noJob = await makePerson({ email: emailOf('n') });
		const visitor = await makePerson({ email: emailOf('v'), nonMemberStatus: 'visitor' });
		await q(`update person set usher = true where id = $1`, [visitor.id]);
		const gone = await usher({ email: emailOf('g') });
		await q(`update person set deceased_date = '2026-01-01' where id = $1`, [gone.id]);
		const teacherEmail = emailOf('t');
		const teacher = await makePerson({ email: teacherEmail });
		await classWith(teacher.id);

		const emails = [usherEmail, teacherEmail, (await one('select email from person where id = $1', [noJob.id])).email, (await one('select email from person where id = $1', [visitor.id])).email, (await one('select email from person where id = $1', [gone.id])).email, 'nobody@pass.example.org', 'not an email'];
		const answers = await Promise.all(emails.map(ask));
		for (const a of answers) {
			expect(a.status).toBe(200);
			expect(a.body).toBe(answers[0].body);
		}
		expect(answers[0].body).toContain(SAME_ANSWER);

		expect((await mailTo(usherEmail, since)).length).toBe(1);
		const [tmail] = await mailTo(teacherEmail, since);
		expect(tmail.text).toMatch(/\/pass\/in\/[A-Za-z0-9_-]{43}/);
		await new Promise((r) => setTimeout(r, 500));
		for (const e of emails.slice(2)) expect(await mailTo(e, since, 0), e).toEqual([]);
		const logins = await q(`select person_id from pass_login where created_at > now() - interval '1 minute'`);
		expect(logins.map((l) => l.person_id).sort()).toEqual([u.id, teacher.id].sort());
	});

	it('sends at most 3 links an hour to one address and 10 an hour from one client address', async () => {
		const since = Date.now();
		const email = emailOf('r');
		await usher({ email });
		for (let i = 0; i < 5; i++) expect((await ask(email)).body).toContain(SAME_ANSWER);
		expect((await one(`select count(*)::int as n from pass_login where sent_to = $1 and created_at > now() - interval '1 hour'`, [email])).n).toBe(3);
		expect((await mailTo(email, since)).length).toBeLessThanOrEqual(3);

		await q(`update pass_login set created_at = created_at - interval '2 hours'`);
		const many: string[] = [];
		for (let i = 0; i < 12; i++) {
			const e = emailOf('ip' + i);
			await usher({ email: e });
			many.push(e);
		}
		for (const e of many) expect((await ask(e)).body).toContain(SAME_ANSWER);
		expect((await one(`select count(*)::int as n from pass_login where sent_to = any($1) and created_at > now() - interval '1 hour'`, [many])).n).toBe(10);
	});

	it('tells the phone to ask the church office when email is not set up', async () => {
		const admin = await as('administrator');
		await admin.patch('/api/v1/settings/email', { host: '', from: '' });
		try {
			const r = await page(phone(), '/pass');
			expect(r.body).toContain('Ask the church office to set up your phone');
			expect(r.body).not.toContain('Send me a link');
		} finally {
			await admin.patch('/api/v1/settings/email', { host: 'smtp.passes.test', from: 'office@example.org' });
		}
	});
});

describe('setting up a phone', () => {
	it('uses an emailed link once, within 15 minutes, and leaves no token in the address or the logs', async () => {
		const since = Date.now();
		const email = emailOf('s');
		const p = await usher({ email, firstName: 'Sarah' });
		const mark = await maxAuditId();
		await ask(email);
		const [m] = await mailTo(email, since);
		const token = /\/pass\/in\/([A-Za-z0-9_-]+)/.exec(m.text)![1];
		const login = await one(`select * from pass_login where person_id = $1`, [p.id]);
		expect(login.token_hash).not.toBe(token);
		expect(new Date(login.expires_at).getTime() - new Date(login.created_at).getTime()).toBe(15 * 60_000);

		const c = phone();
		const view = await page(c, `/pass/in/${token}`);
		expect(view.status).toBe(200);
		expect(view.body).toContain(`Set up this phone for Sarah`);
		expect(view.res.headers.get('x-robots-tag')).toMatch(/noindex/);
		expect(view.res.headers.get('cache-control')).toMatch(/no-store/);
		expect(view.res.headers.get('referrer-policy')).toBe('no-referrer');
		// Opening the link changes nothing.
		expect((await one(`select used_at from pass_login where id = $1`, [login.id])).used_at).toBeNull();

		const r = await useLink(c, token);
		expect(r.status).toBe(303);
		expect(r.headers.get('location')).toBe('/pass');
		const set = r.headers.getSetCookie().find((x) => x.startsWith('ms_pass='))!;
		expect(set).toMatch(/HttpOnly/i);
		expect(set).toMatch(/SameSite=Lax/i);
		expect(set).toMatch(/Path=\/pass/i);
		const cookie = c.jar.get('ms_pass')!;
		const home = await page(c, '/pass');
		expect(home.body).toContain('Your pass');
		expect(home.body).toContain('Record a count');
		expect(home.body).toContain('Not you? Tell the church office.');

		const device = await one(`select * from pass_device where person_id = $1`, [p.id]);
		expect(device.token_hash).not.toBe(cookie);
		expect(device.label).toBe('iPhone, Safari');
		const rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity}`)).toEqual(['email pass_login', 'create pass_device']);
		expect(rows[1].meta).toMatchObject({ source: 'pass', personId: p.id, passDeviceId: device.id, device: 'iPhone, Safari' });
		expect(rows[1].user_name).toBe('Sarah ' + (await one('select last_name from person where id = $1', [p.id])).last_name + ' (pass, iPhone, Safari)');
		const all = JSON.stringify(rows);
		expect(all).not.toContain(token);
		expect(all).not.toContain(cookie);

		// Once only.
		expect((await useLink(phone(), token)).status).toBe(404);
		expect((await page(phone(), `/pass/in/${token}`)).status).toBe(404);
	});

	it('refuses a link after 15 minutes, and an unknown one, with the same plain page', async () => {
		const p = await usher();
		const { token } = await inPersonLink(p.id);
		await q(`update pass_login set expires_at = now() - interval '1 second' where person_id = $1`, [p.id]);
		const late = await page(phone(), `/pass/in/${token}`);
		expect(late.status).toBe(404);
		expect(late.body).toContain("This link isn't active.");
		expect((await useLink(phone(), token)).status).toBe(404);
		const unknown = await page(phone(), `/pass/in/${'x'.repeat(43)}`);
		expect(unknown.status).toBe(404);
		expect(unknown.body).toContain("This link isn't active.");
	});

	it('in person: needs a job, is audited as the administrator, and is never logged with its token', async () => {
		const nobody = await makePerson();
		expect((await (await as('administrator')).post(`/api/v1/people/${nobody.id}/pass-link`)).status).toBe(400);
		const p = await usher();
		const mark = await maxAuditId();
		const l = await inPersonLink(p.id);
		expect(l.qr).toContain('<svg');
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'create', entity: 'pass_login' });
		expect(rows[0].user_name).not.toMatch(/pass/);
		expect(JSON.stringify(rows)).not.toContain(l.token);
		const { c } = await setUp(p.id);
		expect((await one(`select created_by from pass_device where person_id = $1`, [p.id])).created_by).toBeTruthy();
		expect((await page(c, '/pass')).body).toContain('Your pass');
	});

	it('only members and attenders can be ushers', async () => {
		const v = await makePerson({ nonMemberStatus: 'visitor' });
		expect((await (await as('administrator')).put(`/api/v1/people/${v.id}/usher`, { usher: true })).status).toBe(400);
	});
});

describe('what a pass opens', () => {
	it("an usher's pass opens the count form only: not a class, a person page, the API or MCP", async () => {
		const p = await usher();
		const other = await makePerson();
		const cls = await classWith(other.id);
		const { c } = await setUp(p.id);
		expect((await page(c, '/pass/count')).status).toBe(200);
		expect((await page(c, `/pass/class/${cls}`)).status).toBe(403);
		for (const path of ['/api/v1/people', `/api/v1/people/${p.id}`, '/api/v1/search?q=a', '/api/v1/passes']) {
			const r = await c.fetch(path, { headers: { accept: 'application/json' } });
			expect([401, 403], path).toContain(r.status);
		}
		const person = await c.fetch(`/members/${p.id}`, { headers: html });
		expect(person.status).not.toBe(200);
		const mcp = await c.fetch('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${c.jar.get('ms_pass')}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
		expect([401, 403, 404]).toContain(mcp.status);
	});

	it("a teacher's pass opens their own class only, and a substitute's only on their dates", async () => {
		const t = await makePerson({ firstName: 'Teacher' });
		const mine = await classWith(t.id);
		const other = await classWith((await makePerson()).id);
		const subbing = await classWith(t.id, `'assistant', true, current_date - 1, current_date + 1`);
		const over = await classWith(t.id, `'assistant', true, current_date - 7, current_date - 1`);
		const { c } = await setUp(t.id);
		expect((await page(c, `/pass/class/${mine}`)).status).toBe(200);
		expect((await page(c, `/pass/class/${subbing}`)).status).toBe(200);
		expect((await page(c, `/pass/class/${other}`)).status).toBe(403);
		expect((await page(c, `/pass/class/${over}`)).status).toBe(403);
		expect((await page(c, '/pass/count')).status).toBe(403);
		// Taking the job away takes the page away on the next request.
		await q(`update group_member set left_on = current_date where group_id = $1`, [mine]);
		expect((await page(c, `/pass/class/${mine}`)).status).toBe(403);
	});

	it('works only around service times', async () => {
		const p = await usher();
		const { c } = await setUp(p.id);
		try {
			await servicesAt(12);
			const closed = await page(c, '/pass/count');
			expect(closed.status).toBe(200);
			expect(closed.body).toMatch(/This opens (today|on \w+day) at \d{1,2}:\d{2} [ap]m\./);
			expect(closed.body).not.toContain('aria-label="Record a count"');
			expect((await page(c, '/pass')).body).toMatch(/This opens/);
			// Saving is refused outside the window, not just hidden.
			const shut = await c.fetch('/pass/count/form', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ date: '2026-01-04', serviceId: added[0], total: 10 }) });
			expect(shut.status).toBe(403);
			expect((await shut.json()).error).toMatch(/This opens/);
			await servicesAt(0);
			const open = await page(c, '/pass/count');
			expect(open.body).toContain('aria-label="Record a count"');
		} finally {
			await servicesAt(0);
		}
	});
});

describe('an usher recording a count with a pass', () => {
	const post = (c: Client, body: unknown) => c.fetch('/pass/count/form', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });

	it('saves as the person and device, audited with source pass; changes only its own counts within 14 days', async () => {
		const p = await usher({ firstName: 'Counter' });
		const { c } = await setUp(p.id);
		const form = await (await c.fetch('/pass/count/form', { headers: { accept: 'application/json' } })).json();
		expect(form.defaultServiceId).toBe(added[0]);
		const day = form.today as string;
		const since = await maxAuditId();
		const r = await post(c, { date: day, serviceId: added[0], total: 87, children: 20, visitors: 3 });
		expect(r.status, await r.clone().text()).toBe(201);
		const row = await one(`select * from service_count where service_id = $1 and count_date = $2`, [added[0], day]);
		expect(row.entered_by).toBeNull();
		expect(row.entered_by_person_id).toBe(p.id);
		const dev = await one(`select id, label from pass_device where person_id = $1 and revoked_at is null`, [p.id]);
		expect(row.pass_device_id).toBe(dev.id);
		const [a] = (await auditSince(since)).filter((x) => x.entity === 'service_count');
		expect(a.meta).toMatchObject({ source: 'pass', personId: p.id, passDeviceId: dev.id, device: dev.label });
		expect(a.user_name).toBe(`Counter ${p.lastName} (pass, ${dev.label})`);
		// Its own count: a change is kept with the old number in the history.
		expect((await post(c, { date: day, serviceId: added[0], total: 88 })).status).toBe(200);
		// Someone else's count, or one older than 14 days: refused.
		const other = await usher();
		const { c: c2 } = await setUp(other.id);
		const theirs = await post(c2, { date: day, serviceId: added[0], total: 1 });
		expect(theirs.status).toBe(403);
		const old = new Date(`${day}T12:00:00Z`);
		old.setUTCDate(old.getUTCDate() - 15);
		const tooOld = await post(c, { date: old.toISOString().slice(0, 10), serviceId: added[0], total: 5 });
		expect(tooOld.status).toBe(403);
		expect((await one(`select total from service_count where id = $1`, [row.id])).total).toBe(88);
		await q(`delete from service_count where service_id = $1`, [added[0]]);
	});

	it("a teacher's pass cannot read or post counts", async () => {
		const t = await makePerson({ firstName: 'Teacher' });
		await classWith(t.id);
		const { c } = await setUp(t.id);
		expect((await c.fetch('/pass/count/form', { headers: { accept: 'application/json' } })).status).toBe(403);
		expect((await post(c, { date: '2026-01-04', serviceId: added[0], total: 10 })).status).toBe(403);
	});
});

describe("a teacher's class with a pass", () => {
	const send = (c: Client, method: string, path: string, body?: unknown) =>
		c.fetch(path, { method, headers: { 'content-type': 'application/json', accept: 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

	it('takes the roll, adds a visitor and sends the report as the person and device; nothing outside the class', async () => {
		const t = await makePerson({ firstName: 'Teacher' });
		const student = await makePerson({ firstName: 'Student' });
		const cls = await classWith(t.id);
		await q(`insert into group_member (group_id, person_id, role, joined_on) values ($1, $2, 'member', current_date - 30)`, [cls, student.id]);
		const other = await classWith((await makePerson()).id);
		const { c } = await setUp(t.id);
		const pg = await page(c, `/pass/class/${cls}`);
		expect(pg.status).toBe(200);
		expect(pg.body).toContain(student.lastName);
		expect(pg.body).not.toContain('Assign a visit');

		// The visitor search finds earlier visitors only, never members or attenders, and no households.
		const visitorBefore = await makePerson({ firstName: 'Returning', nonMemberStatus: 'visitor' });
		const found = await (await send(c, 'GET', `/pass/class/${cls}/visitors?q=${encodeURIComponent(visitorBefore.lastName)}`)).json();
		expect(found.map((x: any) => x.id)).toEqual([visitorBefore.id]);
		expect(found[0].household).toBeNull();
		const attender = await (await send(c, 'GET', `/pass/class/${cls}/visitors?q=${encodeURIComponent(student.lastName)}`)).json();
		expect(attender).toEqual([]);

		const day = (await one(`select current_date::text as d`)).d as string;
		const since = await maxAuditId();
		const v = await send(c, 'POST', `/pass/class/${cls}/visitors`, { date: day, firstName: 'New', lastName: fake('Visitor') });
		expect(v.status, await v.clone().text()).toBe(201);
		const visitor = await v.json();
		const r = await send(c, 'PUT', `/pass/class/${cls}/report`, { date: day, present: [student.id, visitor.personId], bibles: 2, offeringCents: 300 });
		expect(r.status, await r.clone().text()).toBe(200);
		const dev = await one(`select id, label from pass_device where person_id = $1 and revoked_at is null`, [t.id]);
		const rep = await one(`select * from ss_report where group_id = $1 and report_date = $2`, [cls, day]);
		expect(rep).toMatchObject({ present: 2, visitors: 1, submitted_by: null, submitted_by_person_id: t.id, pass_device_id: dev.id });
		const rows = (await auditSince(since)).filter((a) => a.meta?.source === 'pass');
		expect(rows.length).toBeGreaterThanOrEqual(2);
		for (const a of rows) expect(a.meta).toMatchObject({ personId: t.id, passDeviceId: dev.id, device: dev.label, classId: cls });

		// Not another class, not assigning visits, not older than 14 days.
		expect((await send(c, 'PUT', `/pass/class/${other}/report`, { date: day, present: [] })).status).toBe(403);
		expect((await send(c, 'GET', `/pass/class/${other}/visitors?q=ab`)).status).toBe(403);
		expect((await send(c, 'POST', `/api/v1/sunday-school/classes/${cls}/assign`, { personId: student.id })).status).toBe(401);
		const old = (await one(`select (current_date - 15)::text as d`)).d as string;
		expect((await send(c, 'PUT', `/pass/class/${cls}/report`, { date: old, present: [] })).status).toBe(403);
	});
});

describe('stopping a pass', () => {
	it('revoking a device stops it on the next request, with one audit row', async () => {
		const p = await usher();
		const { c } = await setUp(p.id);
		const keep = await setUp(p.id);
		const [d] = await q(`select id from pass_device where person_id = $1 order by created_at limit 1`, [p.id]);
		const admin = await as('administrator');
		const list = await admin.get('/api/v1/passes');
		expect(list.body.some((x: { id: string; flags: string[] }) => x.id === d.id && x.flags.includes('New device this week'))).toBe(true);
		const mark = await maxAuditId();
		expect((await admin.del(`/api/v1/passes/${d.id}`)).status).toBe(200);
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'delete', entity: 'pass_device', entity_id: d.id });
		const after = await page(c, '/pass');
		expect(after.body).toContain('Set up this phone');
		expect(after.body).toContain("isn't active any more");
		expect(c.jar.has('ms_pass')).toBe(false);
		const count = await c.fetch('/pass/count', { headers: html });
		expect(count.status).toBe(303);
		// The other phone keeps working.
		expect((await page(keep.c, '/pass')).body).toContain('Your pass');
	});

	it('a person removed from the church book, dismissed, or who died loses their pass at once', async () => {
		const removed = await usher();
		const r = await setUp(removed.id);
		expect((await (await as('clerk')).del(`/api/v1/people/${removed.id}`)).status).toBe(200);
		expect((await one(`select revoked_by from pass_device where person_id = $1`, [removed.id])).revoked_by).toBe('system');
		expect((await page(r.c, '/pass')).body).toContain('Set up this phone');

		const member = await usher();
		expect((await addEvent(member.id, 'received_statement', '2020-01-05')).status).toBe(201);
		const m = await setUp(member.id);
		expect((await page(m.c, '/pass')).body).toContain('Your pass');
		expect((await addEvent(member.id, 'dismissed_letter', '2026-01-04', { church: 'Example Baptist Church' })).status).toBe(201);
		expect((await one(`select revoked_at from pass_device where person_id = $1`, [member.id])).revoked_at).not.toBeNull();
		expect((await page(m.c, '/pass')).body).toContain('Set up this phone');

		const died = await usher();
		const dd = await setUp(died.id);
		expect((await (await as('clerk')).patch(`/api/v1/people/${died.id}`, { deceasedDate: '2026-12-01' })).status).toBe(200);
		expect((await page(dd.c, '/pass')).body).toContain('Set up this phone');
	});

	it('a third phone revokes the oldest and emails the person', async () => {
		const email = emailOf('third');
		const p = await usher({ email });
		const one1 = await setUp(p.id);
		const two = await setUp(p.id);
		const since = Date.now();
		const three = await setUp(p.id);
		const devices = await q(`select revoked_at from pass_device where person_id = $1 order by created_at`, [p.id]);
		expect(devices.map((d) => d.revoked_at !== null)).toEqual([true, false, false]);
		expect((await page(one1.c, '/pass')).body).toContain('Set up this phone');
		expect((await page(two.c, '/pass')).body).toContain('Your pass');
		expect((await page(three.c, '/pass')).body).toContain('Your pass');
		const [m] = await mailTo(email, since);
		expect(m.text).toContain("Your pass was set up on a new phone. If this wasn't you, tell the church office.");
	});
});
