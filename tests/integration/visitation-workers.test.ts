/**
 * Visitation workers are people, not users. Assignments go to a worker (person) or a visitation team, the
 * migration moves user assignments to the user's person, and being a worker opens nothing in MannaScript.
 */
import { describe, it, expect } from 'vitest';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { migrateAndGrant } from '../../scripts/migrate.mjs';
import { as, base } from '../helpers/session';
import { auditSince, maxAuditId, one, q } from '../helpers/db';
import { fake, makePerson, personOf } from '../helpers/fixtures';

const DB = 'mannascript_visitation_migration_check';

async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>) {
	const c = new pg.Client({ connectionString: url });
	await c.connect();
	try {
		return await fn(c);
	} finally {
		await c.end();
	}
}

async function makeTeam(memberIds: string[], name = fake('Team')) {
	const [g] = await q(`insert into "group" (name, kind) values ($1, 'visitation') returning id`, [name]);
	for (const [i, id] of memberIds.entries()) await q(`insert into group_member (group_id, person_id, role) values ($1, $2, $3)`, [g.id, id, i === 0 ? 'leader' : 'member']);
	return g.id as string;
}

describe('migration from user assignments to person assignments', () => {
	it('maps each user to their person, creates and links a person when there is none, and reports it', async () => {
		const admin = process.env.TEST_DATABASE_ADMIN_URL!;
		const url = admin.replace(/\/[^/]+$/, `/${DB}`);
		await withClient(admin, async (c) => {
			await c.query(`drop database if exists ${DB} with (force)`);
			await c.query(`create database ${DB}`);
		});
		const dir = await mkdtemp(path.join(tmpdir(), 'ms-mig-'));
		try {
			await cp('drizzle', dir, { recursive: true });
			const journalPath = path.join(dir, 'meta', '_journal.json');
			const journal = JSON.parse(await readFile(journalPath, 'utf8'));
			const cut = journal.entries.findIndex((e: { tag: string }) => e.tag === '0019_visitation_workers');
			expect(cut).toBeGreaterThan(0);
			await writeFile(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, cut) }));
			await migrateAndGrant({ ownerUrl: url, migrationsDir: dir });

			const ids = await withClient(url, async (c) => {
				const linked = (await c.query(`insert into person (first_name, last_name) values ('Linked', 'Worker') returning id`)).rows[0].id;
				await c.query(`insert into "user" (id, name, email, person_id) values ('u-linked', 'Linked Worker', 'linked@test.example', $1), ('u-none', 'Ruth Ann Unlinked', 'none@test.example', null)`, [linked]);
				const visitor = (await c.query(`insert into person (first_name, last_name, follow_up_user_id) values ('Visited', 'One', 'u-linked') returning id`)).rows[0].id;
				const other = (await c.query(`insert into person (first_name, last_name, follow_up_user_id) values ('Visited', 'Two', 'u-none') returning id`)).rows[0].id;
				await c.query(`insert into visit (person_id, visit_date, outcomes, assigned_to) values ($1, '2026-11-01', '{visited}', 'u-linked'), ($2, '2026-11-02', '{visited}', 'u-none')`, [visitor, other]);
				return { linked, visitor, other };
			});

			await writeFile(journalPath, JSON.stringify(journal));
			await migrateAndGrant({ ownerUrl: url, migrationsDir: dir });

			await withClient(url, async (c) => {
				const created = (await c.query(`select person_id from "user" where id = 'u-none'`)).rows[0].person_id;
				expect(created).toBeTruthy();
				expect((await c.query(`select first_name, last_name, visitation_worker from person where id = $1`, [created])).rows[0]).toEqual({ first_name: 'Ruth', last_name: 'Ann Unlinked', visitation_worker: true });
				expect((await c.query(`select follow_up_person_id from person where id = $1`, [ids.visitor])).rows[0].follow_up_person_id).toBe(ids.linked);
				expect((await c.query(`select follow_up_person_id from person where id = $1`, [ids.other])).rows[0].follow_up_person_id).toBe(created);
				const visits = (await c.query(`select person_id, assigned_person_id from visit order by visit_date`)).rows;
				expect(visits).toEqual([{ person_id: ids.visitor, assigned_person_id: ids.linked }, { person_id: ids.other, assigned_person_id: created }]);
				const report = (await c.query(`select meta from audit_log where entity = 'migration' and entity_id = '0019_visitation_workers'`)).rows[0].meta;
				expect(report).toMatchObject({ assignmentsMovedOnPeople: 2, assignmentsMovedOnVisits: 2 });
				expect(report.peopleCreatedForUsers).toEqual([{ userId: 'u-none', userName: 'Ruth Ann Unlinked', personId: created }]);
				expect((await c.query(`select count(*)::int as n from audit_log where entity = 'person' and entity_id = $1`, [created])).rows[0].n).toBe(1);
				const cols = (await c.query(`select column_name from information_schema.columns where table_name in ('person', 'visit') and column_name in ('follow_up_user_id', 'assigned_to')`)).rows;
				expect(cols).toEqual([]);
			});
		} finally {
			await rm(dir, { recursive: true, force: true });
			await withClient(admin, (c) => c.query(`drop database if exists ${DB} with (force)`));
		}
	});
});

describe('visitation workers and teams', () => {
	it('lists workers: people marked as workers, and people linked to users with visitation.log', async () => {
		const marked = await makePerson({ firstName: 'Marked', visitationWorker: true, workerPhone: '555-0100' });
		const plain = await makePerson({ firstName: 'Plain' });
		const viaUser = await personOf('visitation');
		const r = await (await as('visitation')).get('/api/v1/visitation/workers');
		expect(r.status).toBe(200);
		const ids = r.body.workers.map((w: any) => w.id);
		expect(ids).toContain(marked.id);
		expect(ids).toContain(viaUser);
		expect(ids).not.toContain(plain.id);
		expect(r.body.workers.find((w: any) => w.id === marked.id).phone).toBe('555-0100');
	});

	it('assigns a follow-up to a worker or a team, shows the name, and refuses anyone else', async () => {
		const worker = await makePerson({ firstName: 'Willing', visitationWorker: true });
		const helper = await makePerson({ firstName: 'Helper', visitationWorker: true });
		const team = await makeTeam([worker.id, helper.id], 'Thursday team ' + fake());
		const p = await makePerson({ nonMemberStatus: 'visitor', lastName: fake('Assign') });
		const v = await as('visitation');
		const mark = await maxAuditId();
		expect((await v.patch(`/api/v1/people/${p.id}/follow-up`, { assignee: `person:${worker.id}`, nextStep: 'Call' })).status).toBe(200);
		expect((await auditSince(mark)).map((x) => `${x.action} ${x.entity}`)).toEqual(['update follow_up']);
		let row = (await (await as('clerk')).get(`/api/v1/visitors?q=${p.lastName}`)).body[0];
		expect(row).toMatchObject({ assignee: `person:${worker.id}`, assignedToName: `Willing ${worker.lastName}` });

		expect((await v.patch(`/api/v1/people/${p.id}/follow-up`, { assignee: `team:${team}` })).status).toBe(200);
		row = (await (await as('clerk')).get(`/api/v1/visitors?q=${p.lastName}`)).body[0];
		expect(row.assignee).toBe(`team:${team}`);
		expect(row.assignedToName).toMatch(/^Thursday team/);
		expect(await one('select follow_up_person_id, follow_up_team_id from person where id = $1', [p.id])).toEqual({ follow_up_person_id: null, follow_up_team_id: team });

		// Any member or attender can be assigned, and becomes a visitation worker; visitors and prospects never.
		const notWorker = await makePerson();
		const before = await maxAuditId();
		expect((await v.patch(`/api/v1/people/${p.id}/follow-up`, { assignee: `person:${notWorker.id}` })).status).toBe(200);
		expect(await one('select visitation_worker from person where id = $1', [notWorker.id])).toEqual({ visitation_worker: true });
		expect((await auditSince(before)).map((x) => `${x.action} ${x.entity}`)).toContain('update person');
		const guest = await makePerson({ nonMemberStatus: 'prospect' });
		expect((await v.patch(`/api/v1/people/${p.id}/follow-up`, { assignee: `person:${guest.id}` })).status).toBe(400);
		const [ministry] = await q(`insert into "group" (name, kind) values ('Not a team', 'ministry') returning id`);
		expect((await v.patch(`/api/v1/people/${p.id}/follow-up`, { assignee: `team:${ministry.id}` })).status).toBe(400);
		expect((await (await as('deacon')).patch(`/api/v1/people/${p.id}/follow-up`, { assignee: `person:${worker.id}` })).status).toBe(403);
	});

	it('"Assigned to me" covers my own assignments and my teams', async () => {
		const me = await personOf('visitation');
		const mate = await makePerson({ firstName: 'Mate', visitationWorker: true });
		const team = await makeTeam([mate.id, me]);
		const last = fake('Mine');
		const mine = await makePerson({ nonMemberStatus: 'visitor', lastName: last, firstName: 'Mine' });
		const ours = await makePerson({ nonMemberStatus: 'visitor', lastName: last, firstName: 'Ours' });
		const theirs = await makePerson({ nonMemberStatus: 'visitor', lastName: last, firstName: 'Theirs' });
		const v = await as('visitation');
		await v.patch(`/api/v1/people/${mine.id}/follow-up`, { assignee: `person:${me}` });
		await v.patch(`/api/v1/people/${ours.id}/follow-up`, { assignee: `team:${team}` });
		await v.patch(`/api/v1/people/${theirs.id}/follow-up`, { assignee: `person:${mate.id}` });
		const list = (await v.get(`/api/v1/visitors?filter=mine&q=${last}`)).body.map((x: any) => x.id).sort();
		expect(list).toEqual([mine.id, ours.id].sort());
	});

	it('"who went" takes workers (people) and records their names', async () => {
		const w = await makePerson({ firstName: 'Goer', visitationWorker: true });
		const p = await makePerson({ nonMemberStatus: 'visitor' });
		const r = await (await as('visitation')).post('/api/v1/visits', { personId: p.id, outcomes: ['visited'], workers: [{ personId: w.id }, { name: 'A friend' }] });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		expect(r.body.visit.workers).toEqual([{ personId: w.id, name: `Goer ${w.lastName}` }, { personId: null, name: 'A friend' }]);
	});

	it('being a worker gives no access: a worker without an account cannot reach any app page', async () => {
		const res = await fetch(`${base()}/visitors`, { redirect: 'manual' });
		expect([302, 303, 307]).toContain(res.status);
		expect((await fetch(`${base()}/api/v1/visitation/workers`)).status).toBe(401);
	});

	it('visitation team is a group kind', async () => {
		const r = await (await as('clerk')).post('/api/v1/groups', { name: 'Saturday team ' + fake(), kind: 'visitation' });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
	});
});
