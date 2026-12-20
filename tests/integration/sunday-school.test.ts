/**
 * Sunday school: a teacher reports only for their own class and only within 14 days; a visitor added in
 * My class becomes a Visitor with the right first visit (and is not entered twice); enrolled is a snapshot;
 * promotion ends and starts memberships in one audited transaction; absentees and Assign a visit; the class
 * offering never becomes a gift; the report compares with last week.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { as, userOf } from '../helpers/session';
import { q, one, count, maxAuditId, auditSince } from '../helpers/db';
import { enrollInClassTaughtBy, fake, makePerson } from '../helpers/fixtures';
import { addDays, sundayOnOrBefore } from '../../src/lib/sundaySchool';

const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

let kid: string;
let mine: string;
let other: string;

beforeAll(async () => {
	kid = (await makePerson({ firstName: 'Classkid' })).id;
	mine = await enrollInClassTaughtBy(kid, userOf('teacher').id);
	const [o] = await q(`insert into "group" (name, kind, takes_attendance) values ('Someone else''s class', 'class', true) returning id`);
	other = o.id;
});

afterAll(async () => {
	await (await as('superintendent')).patch('/api/v1/settings/sunday-school', { promotionDate: '', absentWeeks: 3 });
});

describe('the weekly class report', () => {
	it('a teacher reports only for their own class, and only for the last 14 days', async () => {
		const teacher = await as('teacher', true);
		const roll = await teacher.get(`/api/v1/sunday-school/classes/${mine}/roll?date=${today}`);
		expect(roll.status, JSON.stringify(roll.body)).toBe(200);
		expect(roll.body.students.map((s: any) => s.personId)).toEqual([kid]);
		expect((await teacher.get(`/api/v1/sunday-school/classes/${other}/roll`)).status).toBe(404);
		expect((await teacher.put(`/api/v1/sunday-school/classes/${other}/report`, { date: today, present: [] })).status).toBe(404);

		const saved = await teacher.put(`/api/v1/sunday-school/classes/${mine}/report`, { date: today, present: [kid], bibles: 1, offeringCents: 125, note: 'Good lesson' });
		expect(saved.status, JSON.stringify(saved.body)).toBe(200);
		expect(saved.body).toMatchObject({ enrolled: 1, present: 1, visitors: 0, bibles: 1, offeringCents: 125, submittedBy: userOf('teacher').id });
		expect((await teacher.put(`/api/v1/sunday-school/classes/${mine}/report`, { date: addDays(today, -14), present: [] })).status).toBe(200);
		expect((await teacher.put(`/api/v1/sunday-school/classes/${mine}/report`, { date: addDays(today, -20), present: [] })).status).toBe(403);
		expect((await teacher.put(`/api/v1/sunday-school/classes/${mine}/report`, { date: addDays(today, 1), present: [] })).status).toBe(400);
		const stranger = await makePerson({ firstName: 'Stranger' });
		expect((await teacher.put(`/api/v1/sunday-school/classes/${mine}/report`, { date: today, present: [stranger.id] })).status).toBe(400);
		// The superintendent reports for any class, any day up to today.
		expect((await (await as('superintendent')).put(`/api/v1/sunday-school/classes/${mine}/report`, { date: addDays(today, -20), present: [kid] })).status).toBe(200);
		// The deacon sees classes but takes no roll.
		expect((await (await as('deacon')).get(`/api/v1/sunday-school/classes/${mine}/roll`)).status).toBe(403);
	});

	it('a visitor added in My class becomes a Visitor, first visit that day, and is not entered twice', async () => {
		const teacher = await as('teacher', true);
		const last = fake('Visitwell');
		const v = await teacher.post(`/api/v1/sunday-school/classes/${mine}/visitors`, { date: today, firstName: 'Vera', lastName: last, parentName: 'Paula Parentson', phone: '812-555-0177' });
		expect(v.status, JSON.stringify(v.body)).toBe(201);
		expect(v.body).toMatchObject({ name: `Vera ${last}`, created: true });
		const p = await one(`select * from person where id = $1`, [v.body.personId]);
		expect(p).toMatchObject({ non_member_status: 'visitor', first_visit_date: today, household_role: 'child' });
		const parent = await one(`select * from person where household_id = $1 and household_role = 'head'`, [p.household_id]);
		expect(parent).toMatchObject({ first_name: 'Paula', last_name: 'Parentson', non_member_status: 'prospect', mobile_phone: '812-555-0177' });
		expect(await count('group_attendance', 'group_id = $1 and person_id = $2 and meeting_date = $3 and present', [mine, v.body.personId, today])).toBe(1);

		// Next week: found by name, marked present, not entered again.
		const found = await teacher.get(`/api/v1/sunday-school/classes/${mine}/visitors?q=${encodeURIComponent(`Vera ${last}`)}`);
		expect(found.body.map((x: any) => x.id)).toContain(v.body.personId);
		const again = await teacher.post(`/api/v1/sunday-school/classes/${mine}/visitors`, { date: addDays(today, -7), personId: v.body.personId });
		expect(again.body).toMatchObject({ personId: v.body.personId, created: false });
		expect(await count('person', 'last_name = $1', [last])).toBe(1);

		const saved = await teacher.put(`/api/v1/sunday-school/classes/${mine}/report`, { date: today, present: [kid, v.body.personId] });
		expect(saved.body).toMatchObject({ present: 2, visitors: 1 });
		const roll = (await teacher.get(`/api/v1/sunday-school/classes/${mine}/roll?date=${today}`)).body;
		expect(roll.visitors.map((x: any) => x.personId)).toEqual([v.body.personId]);
		// Pass-mode scope: names and a parent's phone for children, nothing more.
		expect(Object.keys(roll.students[0]).sort()).toEqual(['child', 'followUp', 'joinedOn', 'name', 'parentName', 'parentPhone', 'personId', 'present']);
	});

	it('keeps enrolled as it was when the report was first sent', async () => {
		const sup = await as('superintendent');
		const late = await makePerson({ firstName: 'Latecomer' });
		await sup.post(`/api/v1/groups/${mine}/members`, { personId: late.id, joinedOn: today });
		const before = await one(`select enrolled from ss_report where group_id = $1 and report_date = $2`, [mine, today]);
		const r = await sup.put(`/api/v1/sunday-school/classes/${mine}/report`, { date: today, present: [kid, late.id] });
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		expect(r.body.enrolled).toBe(before.enrolled);
		expect(r.body.editedAt).toBeTruthy();
		expect((await sup.get(`/api/v1/sunday-school/classes/${mine}/roll?date=${today}`)).body.students).toHaveLength(2);
	});

	it('the class offering is for the report only: no gift is ever recorded', async () => {
		const gifts = await count('contribution');
		await (await as('teacher', true)).put(`/api/v1/sunday-school/classes/${mine}/report`, { date: today, present: [kid], offeringCents: 5000 });
		expect(await count('contribution')).toBe(gifts);
	});

	it('the report compares with last week, by class and department', async () => {
		const sup = await as('superintendent');
		const dep = (await sup.post('/api/v1/sunday-school/departments', { name: fake('Dept'), audience: 'children' })).body;
		const cls = (await sup.post('/api/v1/groups', { name: fake('Report class'), kind: 'class', departmentId: dep.id })).body;
		const a = await makePerson({ firstName: 'Reportkid' });
		await sup.post(`/api/v1/groups/${cls.id}/members`, { personId: a.id, joinedOn: '2026-01-04' });
		const sunday = sundayOnOrBefore(today);
		await sup.put(`/api/v1/sunday-school/classes/${cls.id}/report`, { date: addDays(sunday, -7), present: [] });
		await sup.put(`/api/v1/sunday-school/classes/${cls.id}/report`, { date: sunday, present: [a.id], offeringCents: 300 });
		const r = (await sup.get(`/api/v1/sunday-school/report?date=${sunday}`)).body;
		const d = r.departments.find((x: any) => x.id === dep.id);
		expect(d.classes).toEqual([expect.objectContaining({ id: cls.id, reported: true, enrolled: 1, present: 1, lastWeekPresent: 0, offeringCents: 300 })]);
		expect(d.totals).toMatchObject({ enrolled: 1, present: 1, offeringCents: 300 });
		expect(d.lastWeek.present).toBe(0);
		const pdf = await sup.fetch(`/api/v1/pdf/sunday-school-report?date=${sunday}`);
		expect(pdf.status).toBe(200);
		expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
	});
});

describe('absentees', () => {
	it('shows a student missing after 3 reported Sundays, and Assign a visit sets the normal follow-up', async () => {
		const sup = await as('superintendent');
		const cls = (await sup.post('/api/v1/groups', { name: fake('Absent class'), kind: 'class' })).body;
		const teacherP = await makePerson({ firstName: 'Teachwell' });
		const m = await makePerson({ firstName: 'Missy' });
		await sup.post(`/api/v1/groups/${cls.id}/members`, { personId: teacherP.id, role: 'leader', joinedOn: '2026-01-04' });
		await sup.post(`/api/v1/groups/${cls.id}/members`, { personId: m.id, joinedOn: '2026-01-04' });
		const sunday = sundayOnOrBefore(today);
		for (const w of [14, 7]) await sup.put(`/api/v1/sunday-school/classes/${cls.id}/report`, { date: addDays(sunday, -w), present: [] });
		expect((await sup.get(`/api/v1/sunday-school/classes/${cls.id}/roll?date=${sunday}`)).body.missing).toEqual([]);
		await sup.put(`/api/v1/sunday-school/classes/${cls.id}/report`, { date: sunday, present: [] });
		const roll = (await sup.get(`/api/v1/sunday-school/classes/${cls.id}/roll?date=${sunday}`)).body;
		expect(roll.missing.map((x: any) => x.personId)).toEqual([m.id]);

		expect((await sup.post(`/api/v1/sunday-school/classes/${cls.id}/assign`, { personId: kid })).status).toBe(404);
		const mark = await maxAuditId();
		const r = await sup.post(`/api/v1/sunday-school/classes/${cls.id}/assign`, { personId: m.id });
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		const p = await one(`select follow_up_person_id, follow_up_step, follow_up_due from person where id = $1`, [m.id]);
		expect(p.follow_up_person_id).toBe(teacherP.id);
		expect(p.follow_up_step).toContain('missing from');
		const rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity}`)).toContain('update follow_up');
		// The teacher is now a visitation worker (the normal rule for anyone assigned a visit).
		expect((await one(`select visitation_worker from person where id = $1`, [teacherP.id])).visitation_worker).toBe(true);
	});
});

describe('promotion Sunday', () => {
	it('proposes by grade, and applying ends and starts memberships in one audited transaction', async () => {
		const sup = await as('superintendent');
		const dep = (await sup.post('/api/v1/sunday-school/departments', { name: fake('Promo dept'), audience: 'children' })).body;
		const P = (await sup.post('/api/v1/groups', { name: fake('Promo primary'), kind: 'class', departmentId: dep.id, gradeMin: 1, gradeMax: 3 })).body;
		const J = (await sup.post('/api/v1/groups', { name: fake('Promo juniors'), kind: 'class', departmentId: dep.id, gradeMin: 4, gradeMax: 6 })).body;
		const up = await makePerson({ firstName: 'Upward' });
		const stay = await makePerson({ firstName: 'Stayput' });
		const unknown = await makePerson({ firstName: 'Nograde' });
		for (const s of [up, stay, unknown]) await sup.post(`/api/v1/groups/${P.id}/members`, { personId: s.id, joinedOn: '2026-01-04' });
		await sup.put('/api/v1/sunday-school/grades', { personId: up.id, grade: 4 });
		await sup.put('/api/v1/sunday-school/grades', { personId: stay.id, grade: 2 });

		// Before promotion Sunday nothing can be applied.
		await sup.patch('/api/v1/settings/sunday-school', { promotionDate: addDays(today, 30) });
		expect((await sup.post('/api/v1/sunday-school/promotion', { moves: [{ personId: up.id, from: P.id, to: J.id }] })).status).toBe(409);

		await sup.patch('/api/v1/settings/sunday-school', { promotionDate: today });
		const prop = (await sup.get('/api/v1/sunday-school/promotion')).body;
		const row = (id: string) => prop.rows.find((x: any) => x.personId === id);
		expect(row(up.id)).toMatchObject({ kind: 'move', toClassId: J.id, currentClassId: P.id });
		expect(row(stay.id)).toMatchObject({ kind: 'stay', toClassId: P.id });
		expect(row(unknown.id)).toMatchObject({ kind: 'cant_place' });

		// One bad line and nothing is applied.
		const bad = await sup.post('/api/v1/sunday-school/promotion', { moves: [{ personId: stay.id, from: P.id, to: J.id }, { personId: unknown.id, from: J.id, to: P.id }] });
		expect(bad.status).toBe(409);
		expect(await count('group_member', 'group_id = $1 and person_id = $2 and left_on is null', [P.id, stay.id])).toBe(1);
		expect(await count('group_member', 'group_id = $1 and person_id = $2', [J.id, stay.id])).toBe(0);

		const mark = await maxAuditId();
		const ok = await sup.post('/api/v1/sunday-school/promotion', { moves: [{ personId: up.id, from: P.id, to: J.id }] });
		expect(ok.status, JSON.stringify(ok.body)).toBe(200);
		expect(ok.body).toMatchObject({ moved: 1, left: 0 });
		const old = await one(`select left_on from group_member where group_id = $1 and person_id = $2`, [P.id, up.id]);
		expect(old.left_on).toBe(addDays(today, -1));
		const joined = await one(`select joined_on, left_on from group_member where group_id = $1 and person_id = $2`, [J.id, up.id]);
		expect(joined).toMatchObject({ joined_on: today, left_on: null });
		const rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity}`)).toEqual(['delete group_member', 'create group_member', 'update ss_promotion']);
		expect(rows.every((x) => x.user_id === userOf('superintendent').id)).toBe(true);
	});

	it('only the superintendent promotes', async () => {
		expect((await (await as('teacher')).get('/api/v1/sunday-school/promotion')).status).toBe(403);
		expect((await (await as('clerk')).post('/api/v1/sunday-school/promotion', { moves: [] })).status).toBe(403);
	});
});
