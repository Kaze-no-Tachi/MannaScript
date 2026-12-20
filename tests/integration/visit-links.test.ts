/**
 * Visit links for workers without an account: a link shows only its stops and only the allowed fields,
 * stops working after expiry or revoke, is rate-limited against guessing, and its reports change nothing
 * until a leader approves them.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { as, base, ROLES } from '../helpers/session';
import { auditSince, maxAuditId, one, q } from '../helpers/db';
import { fake, makeHousehold, makePerson } from '../helpers/fixtures';
import { builtinPermissions } from '../../src/lib/permissions';

const SECRET_NOTE = 'Household secret ' + fake('n');
const VISIT_NOTE = 'Visit note ' + fake('v');
const ids: Record<string, string> = {};

async function makeLink(body: Record<string, unknown> = {}) {
	const r = await (await as('visitation')).post('/api/v1/visit-links', { workerPersonId: ids.worker, personIds: [ids.ada], ...body });
	expect(r.status, JSON.stringify(r.body)).toBe(201);
	return r.body as { id: string; url: string; qr: string; expiresAt: string };
}
const pathOf = (url: string) => new URL(url).pathname;
async function open(url: string) {
	const res = await fetch(base() + pathOf(url), { headers: { accept: 'text/html' } });
	return { res, html: await res.text() };
}
async function report(url: string, fields: Record<string, string | string[]>) {
	const body = new URLSearchParams();
	for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) body.append(k, x);
	return fetch(base() + pathOf(url) + '?/report', { method: 'POST', body, headers: { origin: base(), 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
}

beforeAll(async () => {
	ids.worker = (await makePerson({ firstName: 'Walker', visitationWorker: true })).id;
	const h = await makeHousehold('Link', { address1: '5 Example Way', city: 'Sampletown', state: 'IN', postalCode: '47712', homePhone: '812-555-0142', notes: SECRET_NOTE });
	const last = fake('Link');
	ids.ada = (await makePerson({ householdId: h.id, householdRole: 'head', firstName: 'Ada', lastName: last, nonMemberStatus: 'visitor' })).id;
	ids.ben = (await makePerson({ householdId: h.id, householdRole: 'spouse', firstName: 'Ben', lastName: last, nonMemberStatus: 'visitor' })).id;
	ids.other = (await makePerson({ firstName: 'Notonlink', lastName: last, nonMemberStatus: 'visitor' })).id;
	const v = await as('visitation');
	await v.post('/api/v1/visits', { personId: ids.ada, outcomes: ['not_home'], note: VISIT_NOTE, assignee: `person:${ids.worker}`, nextStep: 'Try again Tuesday' });
	await v.post('/api/v1/visits', { personId: ids.other, outcomes: ['not_home'], assignee: `person:${ids.worker}`, nextStep: 'Call' });
	await q(`insert into spiritual_record (person_id, type, event_date) values ($1, 'baptism', '2001-01-01')`, [ids.ada]);
});

describe('making a visit link', () => {
	it('needs visitation.log, a worker, and stops assigned to that worker; audits without the token', async () => {
		const mark = await maxAuditId();
		const l = await makeLink();
		expect(l.url).toMatch(/\/v\/[A-Za-z0-9_-]{43}$/);
		expect(l.qr).toContain('<svg');
		const token = pathOf(l.url).split('/v/')[1];
		const rows = await auditSince(mark);
		expect(rows.map((r) => `${r.action} ${r.entity}`)).toEqual(['create visit_link']);
		expect(JSON.stringify(rows)).not.toContain(token);
		expect((await one('select token_hash from visit_link where id = $1', [l.id])).token_hash).not.toBe(token);
		// Default: 11:59 pm today.
		const exp = new Date(l.expiresAt);
		expect([exp.getHours(), exp.getMinutes()]).toEqual([23, 59]);

		const v = await as('visitation');
		const notAssigned = await makePerson();
		expect((await v.post('/api/v1/visit-links', { workerPersonId: ids.worker, personIds: [notAssigned.id] })).status).toBe(400);
		// A visitor or prospect is never sent on visits.
		const guest = await makePerson({ nonMemberStatus: 'visitor' });
		expect((await v.post('/api/v1/visit-links', { workerPersonId: guest.id, personIds: [ids.ada] })).status).toBe(400);
		expect((await v.post('/api/v1/visit-links', { workerPersonId: ids.worker, personIds: [ids.ada], expiresAt: new Date(Date.now() + 8 * 86_400_000).toISOString() })).status).toBe(400);
		for (const role of ROLES) {
			if (builtinPermissions(role).includes('visitation.log')) continue;
			expect((await (await as(role)).post('/api/v1/visit-links', { workerPersonId: ids.worker, personIds: [ids.ada] })).status, role).toBe(403);
		}
	});
});

describe('opening a visit link', () => {
	it('shows only its stops and only name, address, phone, why and first names; with safe headers', async () => {
		const l = await makeLink();
		const { res, html } = await open(l.url);
		expect(res.status).toBe(200);
		expect(res.headers.get('x-robots-tag')).toMatch(/noindex/);
		expect(res.headers.get('cache-control')).toMatch(/no-store/);
		expect(res.headers.get('referrer-policy')).toBe('no-referrer');
		expect(html).toContain('Ada ');
		expect(html).toContain('5 Example Way');
		expect(html).toContain('tel:8125550142');
		expect(html).toContain('Try again Tuesday');
		expect(html).toMatch(/Household: Ada, Ben/);
		expect(html).not.toContain('Notonlink');
		expect(html).not.toContain(SECRET_NOTE);
		expect(html).not.toContain(VISIT_NOTE);
		expect(html).not.toMatch(/Baptized|Saved Jan|salvation/i);
		// Nothing else in MannaScript opens without signing in.
		const app = await fetch(base() + '/visitors', { redirect: 'manual' });
		expect([302, 303, 307]).toContain(app.status);
	});

	it('audits an open at most once an hour', async () => {
		const l = await makeLink();
		const mark = await maxAuditId();
		await open(l.url);
		await open(l.url);
		const rows = (await auditSince(mark)).filter((r) => r.entity === 'visit_link');
		expect(rows.map((r) => r.action)).toEqual(['open']);
		expect(rows[0].user_name).toMatch(/\(visit link\)$/);
	});

	it('is refused after it expires or is revoked', async () => {
		const l = await makeLink();
		await q(`update visit_link set expires_at = now() - interval '1 minute' where id = $1`, [l.id]);
		let o = await open(l.url);
		expect(o.res.status).toBe(404);
		expect(o.html).toContain('This link has expired.');
		expect(o.html).toContain('Ask your visitation leader for a new one.');
		expect(o.html).not.toContain('5 Example Way');
		expect((await report(l.url, { personId: ids.ada, outcomes: 'visited' })).status).toBe(410);

		const l2 = await makeLink();
		const mark = await maxAuditId();
		expect((await (await as('visitation')).del(`/api/v1/visit-links/${l2.id}`)).status).toBe(200);
		expect((await auditSince(mark)).map((r) => `${r.action} ${r.entity}`)).toEqual(['delete visit_link']);
		o = await open(l2.url);
		expect(o.res.status).toBe(404);
		expect(o.html).toContain('This link has expired.');
		expect((await (await as('deacon')).del(`/api/v1/visit-links/${l2.id}`)).status).toBe(403);
	});
});

describe('reports from a link', () => {
	it('stay pending, change nothing, and are refused for people not on the link', async () => {
		const l = await makeLink();
		const visitsBefore = (await one('select count(*)::int as n from visit where person_id = $1', [ids.ada])).n;
		const mark = await maxAuditId();
		const r = await report(l.url, { personId: ids.ada, outcomes: ['visited', 'invited'], note: 'Came to the door.', nextStep: 'Bring a Bible' });
		expect([200, 303]).toContain(r.status);
		const [rep] = await q('select status, report from visit_report where link_id = $1', [l.id]);
		expect(rep.status).toBe('pending');
		expect(rep.report).toMatchObject({ outcomes: ['visited', 'invited'], note: 'Came to the door.' });
		expect((await one('select count(*)::int as n from visit where person_id = $1', [ids.ada])).n).toBe(visitsBefore);
		expect((await auditSince(mark)).map((x) => `${x.action} ${x.entity}`)).toEqual(['create visit_report']);
		const other = await report(l.url, { personId: ids.other, outcomes: 'visited' });
		expect(other.status).toBe(403);
	});

	it('approval writes the visit and, for Saved, the salvation record; rejection writes nothing', async () => {
		const l = await makeLink();
		await report(l.url, { personId: ids.ada, outcomes: ['gospel_presented', 'saved'], ledBy: 'Walker Example', note: 'Prayed on the porch.', nextStep: 'Talk about baptism' });
		const pending = (await (await as('visitation')).get('/api/v1/visit-reports')).body.find((x: any) => x.personId === ids.ada && x.report.outcomes.includes('saved'));
		expect(pending).toBeTruthy();
		expect((await (await as('deacon')).post(`/api/v1/visit-reports/${pending.id}/approve`)).status).toBe(403);
		const mark = await maxAuditId();
		const ok = await (await as('visitation')).post(`/api/v1/visit-reports/${pending.id}/approve`, {});
		expect(ok.status, JSON.stringify(ok.body)).toBe(200);
		expect((await auditSince(mark)).map((x) => `${x.action} ${x.entity}`)).toEqual(['create spiritual_record', 'create visit', 'update visit_report']);
		expect(ok.body.visit.workers[0]).toMatchObject({ personId: ids.worker });
		expect(ok.body.salvation).toMatchObject({ byWhom: 'Walker Example' });
		const p = await one('select follow_up_person_id, follow_up_step from person where id = $1', [ids.ada]);
		expect(p).toEqual({ follow_up_person_id: ids.worker, follow_up_step: 'Talk about baptism' });
		expect((await (await as('visitation')).post(`/api/v1/visit-reports/${pending.id}/approve`, {})).status).toBe(409);

		await report(l.url, { personId: ids.ada, outcomes: ['not_home'] });
		const second = (await (await as('visitation')).get('/api/v1/visit-reports')).body.find((x: any) => x.personId === ids.ada);
		const before = (await one('select count(*)::int as n from visit where person_id = $1', [ids.ada])).n;
		const markReject = await maxAuditId();
		expect((await (await as('visitation')).post(`/api/v1/visit-reports/${second.id}/reject`, { reason: 'Duplicate' })).status).toBe(200);
		expect((await auditSince(markReject)).map((x) => `${x.action} ${x.entity}`)).toEqual(['update visit_report']);
		expect((await one('select count(*)::int as n from visit where person_id = $1', [ids.ada])).n).toBe(before);
		expect(await one('select status, reject_reason from visit_report where id = $1', [second.id])).toEqual({ status: 'rejected', reject_reason: 'Duplicate' });
	});

	it('a leader can edit a report before approving it', async () => {
		const l = await makeLink();
		await report(l.url, { personId: ids.ada, outcomes: ['visited'], note: 'Typo nite' });
		const r = (await (await as('visitation')).get('/api/v1/visit-reports')).body.find((x: any) => x.personId === ids.ada);
		const ok = await (await as('visitation')).post(`/api/v1/visit-reports/${r.id}/approve`, { note: 'Typo fixed' });
		expect(ok.body.visit.note).toBe('Typo fixed');
	});
});

// Last: once an address has guessed too many tokens, /v/ answers 429 for a while.
describe('guessing tokens', () => {
	it('is rate-limited', async () => {
		let limited = false;
		for (let i = 0; i < 40 && !limited; i++) {
			const res = await fetch(`${base()}/v/${'x'.repeat(43 - String(i).length)}${i}`);
			await res.arrayBuffer();
			if (res.status === 429) limited = true;
		}
		expect(limited).toBe(true);
	});
});
