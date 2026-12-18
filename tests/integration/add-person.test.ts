import { describe, it, expect, beforeAll } from 'vitest';
import sharp from 'sharp';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { as } from '../helpers/session';
import { maxAuditId, auditSince, count, one } from '../helpers/db';
import { fake, makeHousehold } from '../helpers/fixtures';

const today = () => new Date().toISOString().slice(0, 10);

async function add(body: Record<string, unknown>, role: 'clerk' | 'treasurer' = 'clerk') {
	return (await as(role)).post('/api/v1/people/add', { firstName: 'Joiner', lastName: fake('Join'), household: { mode: 'none' }, ...body });
}

// Sign in first, so the sign-in audit row is not counted as part of a save.
beforeAll(async () => {
	await as('clerk');
	await as('treasurer');
});

describe('adding a person and how they join, in one save', () => {
	it('adds a visitor with a first visit date and nothing in the church book', async () => {
		const mark = await maxAuditId();
		const r = await add({ joining: 'visitor', firstVisitDate: '2026-12-13' });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		expect(r.body.person).toMatchObject({ nonMemberStatus: 'visitor', firstVisitDate: '2026-12-13' });
		expect(r.body.event).toBeNull();
		expect((await auditSince(mark)).map((x) => x.entity)).toEqual(['person']);
	});

	it('adds an attender to an existing household', async () => {
		const h = await makeHousehold();
		const mark = await maxAuditId();
		const r = await add({ joining: 'attender', household: { mode: 'existing', id: h.id, role: 'child' } });
		expect(r.body.person).toMatchObject({ householdId: h.id, householdRole: 'child', nonMemberStatus: 'attender' });
		expect((await auditSince(mark)).map((x) => x.entity)).toEqual(['person']);
		expect(await count('household_history', 'person_id = $1', [r.body.person.id])).toBe(1);
	});

	it('receives by letter with a new household: household, person and event, each audited', async () => {
		const mark = await maxAuditId();
		const r = await add({
			joining: 'received_letter',
			receivedDate: '2026-11-08',
			businessMeetingDate: '2026-11-04',
			church: 'Calvary Fictional Baptist Church',
			household: { mode: 'new', role: 'head', address1: '5 Sample St', city: 'Sampletown' }
		});
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		expect(r.body.event).toMatchObject({ type: 'received_letter', eventDate: '2026-11-08', church: 'Calvary Fictional Baptist Church', businessMeetingDate: '2026-11-04' });
		expect(r.body.baptism).toBeNull();
		const rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity}`)).toEqual(['create household', 'create person', 'create membership_event']);
		const h = await one('select name from household where id = $1', [r.body.householdId]);
		expect(h.name).toBe(`${r.body.person.lastName} household`);
		const clerk = await as('clerk');
		const before = await clerk.get('/api/v1/roll?date=2026-11-07');
		const on = await clerk.get('/api/v1/roll?date=2026-11-08');
		expect(before.body.people.map((p: any) => p.id)).not.toContain(r.body.person.id);
		expect(on.body.people.map((p: any) => p.id)).toContain(r.body.person.id);
		expect((await clerk.get(`/api/v1/people/${r.body.person.id}`)).body.status).toBe('member');
	});

	it('receives by experience and baptism and records the baptism in the same save', async () => {
		const mark = await maxAuditId();
		const r = await add({ joining: 'received_experience_baptism', receivedDate: '2026-10-04', baptizedBy: 'Bro. Sample' });
		expect(r.body.baptism).toMatchObject({ type: 'baptism', eventDate: '2026-10-04', byWhom: 'Bro. Sample', elsewhere: false });
		expect((await auditSince(mark)).map((x) => x.entity)).toEqual(['person', 'membership_event', 'spiritual_record']);
		const withDate = await add({ joining: 'received_experience_baptism', receivedDate: '2026-10-11', baptismDate: '2026-10-04' });
		expect(withDate.body.baptism.eventDate).toBe('2026-10-04');
	});

	it('receives by statement', async () => {
		const r = await add({ joining: 'received_statement', receivedDate: today() });
		expect(r.body.event.type).toBe('received_statement');
	});

	it('needs a joining choice and a received date', async () => {
		expect((await add({})).status).toBe(400);
		const r = await add({ joining: 'received_letter', receivedDate: '' });
		expect(r.status).toBe(400);
		expect(r.body.issues.map((i: any) => i.message)).toContain('Enter the date they were received.');
	});

	it('saves nothing when part of the save fails, including the photo', async () => {
		const dir = path.join(process.env.DATA_DIR ?? '/tmp/ms-data', 'photos');
		const filesBefore = (await readdir(dir).catch(() => [])).length;
		const people = await count('person');
		const households = await count('household');
		const audits = await maxAuditId();
		const img = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#1F4E79' } }).jpeg().toBuffer();
		const fd = new FormData();
		// The household and person are written, then the impossible date fails the event insert: all rolled back.
		fd.set('data', JSON.stringify({ firstName: 'Rollback', lastName: fake('Fail'), household: { mode: 'new', role: 'head' }, joining: 'received_letter', receivedDate: '2026-02-30' }));
		fd.set('photo', new Blob([new Uint8Array(img)], { type: 'image/jpeg' }), 'p.jpg');
		const res = await (await as('clerk')).fetch('/api/v1/people/add', { method: 'POST', body: fd, headers: { accept: 'application/json' } });
		expect(res.status).toBeGreaterThanOrEqual(400);
		expect(await count('person')).toBe(people);
		expect(await count('household')).toBe(households);
		expect(await maxAuditId()).toBe(audits);
		expect((await readdir(dir).catch(() => [])).length).toBe(filesBefore);
	});

	it('saves the photo with the person', async () => {
		const img = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#B07A1F' } }).jpeg().toBuffer();
		const fd = new FormData();
		fd.set('data', JSON.stringify({ firstName: 'Pictured', lastName: fake('Photo'), household: { mode: 'none' }, joining: 'attender' }));
		fd.set('photo', new Blob([new Uint8Array(img)], { type: 'image/jpeg' }), 'p.jpg');
		const res = await (await as('clerk')).fetch('/api/v1/people/add', { method: 'POST', body: fd, headers: { accept: 'application/json' } });
		expect(res.status).toBe(201);
		expect((await res.json()).person.photoKey).toMatch(/^[0-9a-f-]{36}$/);
	});

	it('is refused to roles that cannot add people', async () => {
		for (const role of ['treasurer'] as const) expect((await add({ joining: 'attender' }, role)).status).toBe(403);
	});
});
