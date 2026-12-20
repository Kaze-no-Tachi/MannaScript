/** Groups: who sees and changes which group, leaders taking attendance, and history when someone leaves. */
import { describe, it, expect } from 'vitest';
import { as, userOf } from '../helpers/session';
import { q } from '../helpers/db';
import { makePerson } from '../helpers/fixtures';

describe('groups', () => {
	it('lets a leader see their own group and take its attendance, and nothing else', async () => {
		const clerk = await as('clerk');
		const cls = (await clerk.post('/api/v1/groups', { name: 'Primaries (test)', kind: 'class' })).body;
		expect(cls.takesAttendance).toBe(true);
		const other = (await clerk.post('/api/v1/groups', { name: 'Ushers (test)', kind: 'ministry' })).body;
		const kid = await makePerson({ firstName: 'Classkid' });
		const stranger = await makePerson({ firstName: 'Stranger' });
		await clerk.post(`/api/v1/groups/${cls.id}/members`, { personId: kid.id, joinedOn: '2026-01-04' });
		await q(`insert into group_member (group_id, user_id, role) values ($1, $2, 'leader')`, [cls.id, userOf('teacher').id]);

		const teacher = await as('teacher', true);
		// Classes are listed only when asked for: the Groups list is ministries, committees and teams.
		expect((await teacher.get('/api/v1/groups')).body.map((g: any) => g.id)).not.toContain(cls.id);
		const mine = (await teacher.get('/api/v1/groups?kind=class')).body.map((g: any) => g.id);
		expect(mine).toContain(cls.id);
		expect(mine).not.toContain(other.id);
		expect((await teacher.get(`/api/v1/groups/${other.id}`)).status).toBe(404);
		expect((await teacher.get(`/api/v1/people/${kid.id}`)).status).toBe(200);
		expect((await teacher.get(`/api/v1/people/${stranger.id}`)).status).toBe(404);

		const sheet = (await teacher.get(`/api/v1/groups/${cls.id}/attendance?date=2026-12-13`)).body;
		expect(sheet.people.map((p: any) => p.personId)).toEqual([kid.id]);
		const saved = await teacher.put(`/api/v1/groups/${cls.id}/attendance`, { date: '2026-12-13', present: [kid.id] });
		expect(saved.status, JSON.stringify(saved.body)).toBe(200);
		expect(saved.body).toMatchObject({ present: 1, of: 1 });
		expect((await teacher.put(`/api/v1/groups/${cls.id}/attendance`, { date: '2026-12-13', present: [stranger.id] })).status).toBe(400);
		// A leader takes attendance but does not change the group.
		expect((await teacher.patch(`/api/v1/groups/${cls.id}`, { name: 'Renamed' })).status).toBe(403);
	});

	it('keeps the Superintendent in charge of classes only', async () => {
		const sup = await as('superintendent');
		const cls = await sup.post('/api/v1/groups', { name: 'Beginners (test)', kind: 'class' });
		expect(cls.status, JSON.stringify(cls.body)).toBe(201);
		expect((await sup.post('/api/v1/groups', { name: 'Choir (test)', kind: 'ministry' })).status).toBe(403);
		const ministry = (await (await as('clerk')).post('/api/v1/groups', { name: 'Nursery (test)', kind: 'ministry' })).body;
		expect((await sup.get(`/api/v1/groups/${ministry.id}`)).status).toBe(404);
		expect((await sup.get('/api/v1/groups')).body).toEqual([]);
		const classes = (await sup.get('/api/v1/groups?kind=class')).body;
		expect(classes.length).toBeGreaterThan(0);
		expect(classes.every((g: any) => g.kind === 'class')).toBe(true);
	});

	it('end-dates a member who leaves and keeps them in the history', async () => {
		const clerk = await as('clerk');
		const g = (await clerk.post('/api/v1/groups', { name: 'Bus ministry (test)', kind: 'ministry' })).body;
		const p = await makePerson({ firstName: 'Busrider' });
		const m = (await clerk.post(`/api/v1/groups/${g.id}/members`, { personId: p.id })).body;
		expect((await clerk.post(`/api/v1/groups/${g.id}/members`, { personId: p.id })).status).toBe(409);
		expect((await clerk.get(`/api/v1/people/${p.id}/groups`)).body.map((x: any) => x.id)).toEqual([g.id]);
		expect((await clerk.patch(`/api/v1/group-members/${m.id}`, { leftOn: '2026-12-01' })).status).toBe(200);
		const detail = (await clerk.get(`/api/v1/groups/${g.id}`)).body;
		expect(detail.members).toEqual([]);
		expect(detail.former.map((x: any) => [x.personId, x.leftOn])).toEqual([[p.id, '2026-12-01']]);
		expect((await clerk.get(`/api/v1/people/${p.id}/groups`)).body).toEqual([]);
		const [{ n }] = await q(`select count(*)::int as n from group_member where id = $1`, [m.id]);
		expect(n).toBe(1);
	});

	it('prints a roster, copies emails and exports CSV with formulas neutralized', async () => {
		const clerk = await as('clerk');
		const g = (await clerk.post('/api/v1/groups', { name: 'Deacons (test)', kind: 'committee' })).body;
		const p = await makePerson({ firstName: '=SUM(1)', email: 'roster@example.org' });
		await clerk.post(`/api/v1/groups/${g.id}/members`, { personId: p.id, role: 'leader' });
		expect((await clerk.get(`/api/v1/groups/${g.id}/emails`)).body.emails).toEqual(['roster@example.org']);
		const csv = await (await clerk.fetch(`/api/v1/groups/${g.id}/export`)).text();
		expect(csv).toContain(`"'=SUM(1)`);
		for (const photos of ['0', '1']) {
			const res = await clerk.fetch(`/api/v1/groups/${g.id}/roster?photos=${photos}`);
			expect(res.status).toBe(200);
			expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
		}
	});
});
