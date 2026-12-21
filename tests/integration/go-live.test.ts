/**
 * Go live: the demo flag, the migration that marks an older demo church, the dry run and its conflicts,
 * and removing the demo data. Each part runs on its own scratch database (the worker's database has no
 * demo church and other test files share it), seeded with the real seed and with a few real records
 * mixed in. The service runs in this process against that database; the HTTP checks use the worker's
 * server.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFile, readdir } from 'node:fs/promises';
import pg from 'pg';
import { migrateAndGrant } from '../../scripts/migrate.mjs';
import { as } from '../helpers/session';
import { maxAuditId, auditSince } from '../helpers/db';
import { systemActor, type Actor } from '../../src/lib/server/actor';

const workerDbUrl = process.env.DATABASE_URL!;
const withName = (url: string, name: string) => url.replace(/\/[^/]+$/, `/${name}`);

async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>) {
	const c = new pg.Client({ connectionString: url });
	await c.connect();
	try {
		return await fn(c);
	} finally {
		await c.end();
	}
}

/** A migrated scratch database with the built-in roles, the settings and a real administrator, seeded. */
async function scratchChurch(name: string) {
	const admin = process.env.TEST_DATABASE_ADMIN_URL!;
	await withClient(admin, async (c) => {
		await c.query(`drop database if exists ${name} with (force)`);
		await c.query(`create database ${name}`);
	});
	const ownerUrl = withName(process.env.TEST_DATABASE_OWNER_URL!, name);
	await migrateAndGrant({ ownerUrl, appUser: process.env.APP_DB_USER, appPassword: process.env.APP_DB_PASSWORD, migrationsDir: 'drizzle' });
	const { closeDb, db } = await import('../../src/lib/server/db');
	await closeDb();
	process.env.DATABASE_URL = withName(workerDbUrl, name);
	const { ensureBuiltinRoles } = await import('../../src/lib/server/services/roles');
	const { ensureSettings, updateChurch } = await import('../../src/lib/server/services/settings');
	const { insertUser } = await import('../../src/lib/server/services/users');
	await ensureBuiltinRoles();
	await ensureSettings();
	const real = await insertUser(db, { name: 'Real Office Admin', email: `office-${name}@test.example`, password: 'office-password-1', roleKeys: ['administrator'] }, null);
	const { seedDemo, demoTx } = await import('../../src/lib/server/seed');
	await db.transaction((tx) => seedDemo(demoTx(tx)));
	await updateChurch(systemActor(['admin.settings']), { shortName: 'Example Baptist' });
	const actor: Actor = { ...systemActor(['admin.settings', 'admin.users', 'giving.view']), userId: real.id, name: real.name };
	return { ownerUrl, actor, realAdminId: real.id };
}

async function dropScratch(name: string) {
	const { closeDb } = await import('../../src/lib/server/db');
	await closeDb();
	process.env.DATABASE_URL = workerDbUrl;
	await withClient(process.env.TEST_DATABASE_ADMIN_URL!, (c) => c.query(`drop database if exists ${name} with (force)`));
}

/** Direct queries on the scratch database (as the app's role, like the server). */
async function sq<T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []) {
	const { getPool } = await import('../../src/lib/server/db');
	return (await getPool().query<T>(text, params)).rows;
}
const sone = async <T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []) => (await sq<T>(text, params))[0];

const DEMO_TABLES = ['household', 'person', 'contribution', 'user', 'giving_unit', 'envelope_assignment', 'fund', 'faith_promise', 'giving_batch', 'deposit', 'statement_run', 'statement', 'membership_event', 'spiritual_record', 'household_history', 'relationship', 'group', 'group_member', 'group_attendance', 'ss_report', 'service_count', 'visit', 'visit_link', 'visit_report', 'assignment_notice', 'pastoral_note', 'tag', 'person_tag', 'household_tag', 'saved_list', 'report', 'letter_batch', 'letter_log', 'document'];
const KEY: Record<string, string> = { person_tag: "person_id::text || '|' || tag_id::text", household_tag: "household_id::text || '|' || tag_id::text" };
const keyOf = (t: string) => KEY[t] ?? 'id::text';

/** Every row key of every flagged table, split into demo and real. */
async function snapshot() {
	const out: Record<string, { demo: Set<string>; real: Set<string> }> = {};
	for (const t of DEMO_TABLES) {
		const rows = await sq<{ k: string; demo: boolean }>(`select ${keyOf(t)} as k, demo from "${t}"`);
		out[t] = { demo: new Set(rows.filter((r) => r.demo).map((r) => r.k)), real: new Set(rows.filter((r) => !r.demo).map((r) => r.k)) };
	}
	return out;
}

describe('the seed', () => {
	const NAME = 'mannascript_golive_seed';
	beforeAll(async () => {
		await scratchChurch(NAME);
	}, 240_000);
	afterAll(() => dropScratch(NAME));

	it('marks every row it makes as demo, and records when it ran', async () => {
		const seeded = await sone<{ at: string }>(`select (value->>'at') as at from setting where key = 'demo_seed'`);
		expect(seeded?.at).toBeTruthy();
		// The seed's own rows share its transaction's now().
		for (const [t, col] of [['household', 'created_at'], ['person', 'created_at'], ['contribution', 'created_at'], ['visit', 'created_at'], ['group', 'created_at'], ['group_member', 'created_at'], ['service_count', 'entered_at'], ['ss_report', 'submitted_at'], ['report', 'created_at'], ['user', 'created_at']]) {
			const r = await sone<{ demo: number; real: number }>(`select count(*) filter (where demo)::int as demo, count(*) filter (where not demo)::int as real from "${t}" where ${col} = $1::timestamptz`, [seeded.at]);
			expect(r.demo, t).toBeGreaterThan(0);
			expect(r.real, t).toBe(0);
		}
		const users = await sq<{ email: string; demo: boolean }>(`select email, demo from "user" order by email`);
		expect(users.filter((u) => u.demo).map((u) => u.email)).toHaveLength(10);
		expect(users.find((u) => u.email.startsWith('office-'))?.demo).toBe(false);
	});
});

describe('migration 0032 marks an older demo church', () => {
	const NAME = 'mannascript_golive_mark';
	let ownerUrl = '';
	beforeAll(async () => {
		({ ownerUrl } = await scratchChurch(NAME));
	}, 240_000);
	afterAll(() => dropScratch(NAME));

	it("marks the seed's fixtures and everything hanging off them, and nothing a real user made or changed", async () => {
		// Real records, some linked to demo ones.
		const demoHousehold = await sone<{ id: string }>(`select id from household where name = 'Sampleton household'`);
		const demoVisitor = await sone<{ id: string }>(`select id from person where demo and non_member_status = 'visitor' limit 1`);
		const realHousehold = await sone<{ id: string }>(`insert into household (name) values ('Rightway household') returning id`);
		const realPerson = await sone<{ id: string }>(`insert into person (first_name, last_name, household_id, household_role) values ('Jo', 'Rightway', $1, 'head') returning id`, [realHousehold.id]);
		await sq(`insert into person (first_name, last_name, household_id, household_role) values ('Lee', 'Newcomer', $1, 'other')`, [demoHousehold.id]);
		await sq(`insert into visit (person_id, visit_date, outcomes) values ($1, current_date, '{visited}')`, [demoVisitor.id]);
		const fund = await sone<{ id: string }>(`select id from fund where code = 'TITHE'`);
		await sq(`insert into contribution (fund_id, gift_date, amount_cents, method, source) values ($1, current_date, 5000, 'cash', 'manual')`, [fund.id]);
		// A demo person someone edited by hand after seeding.
		const edited = await sone<{ id: string }>(`update person set mobile_phone = '(812) 555-0199', updated_at = now() + interval '1 day' where id = (select id from person where demo and last_name = 'Mockley' and household_role = 'head') returning id`);
		expect(realPerson.id).toBeTruthy();

		// As an install from before the flag: nothing marked, no demo_seed setting.
		const before = await snapshot();
		await withClient(ownerUrl, async (c) => {
			for (const t of DEMO_TABLES) await c.query(`update "${t}" set demo = false`);
			await c.query(`delete from setting where key = 'demo_seed'`);
			const sqlText = await readFile('drizzle/0032_demo_flag.sql', 'utf8');
			const statements = sqlText.split('--> statement-breakpoint').map((s) => s.trim()).filter((s) => s && !/^ALTER TABLE/i.test(s));
			const audit = Number((await c.query('select coalesce(max(id), 0)::int as n from audit_log')).rows[0].n);
			for (const s of statements) await c.query(s);
			const summary = (await c.query(`select meta from audit_log where id > $1 and entity = 'demo'`, [audit])).rows;
			expect(summary).toHaveLength(1);
			expect(summary[0].meta.people).toBeGreaterThan(50);
		});
		const after = await snapshot();

		// No real row is marked.
		for (const t of DEMO_TABLES) for (const k of after[t].demo) expect(before[t].demo.has(k), `${t} ${k} was real`).toBe(true);
		// The seed's rows are marked, except the hand-edited person and what hangs off them.
		const units = (await sq<{ id: string }>(`select id::text from giving_unit where person_id = $1`, [edited.id])).map((r) => r.id);
		const allowed = async (t: string): Promise<Set<string>> => {
			const rows = (sql: string, params: unknown[]) => sq<{ k: string }>(sql, params).then((r) => new Set(r.map((x) => x.k)));
			if (t === 'person') return new Set([edited.id]);
			if (['membership_event', 'spiritual_record', 'household_history', 'group_member', 'group_attendance', 'visit', 'pastoral_note', 'giving_unit'].includes(t)) return rows(`select ${keyOf(t)} as k from "${t}" where person_id = $1`, [edited.id]);
			if (t === 'relationship') return rows(`select id::text as k from relationship where person_id = $1 or related_person_id = $1`, [edited.id]);
			if (['envelope_assignment', 'contribution', 'faith_promise'].includes(t)) return rows(`select id::text as k from "${t}" where giving_unit_id::text = any($1)`, [units]);
			return new Set();
		};
		for (const t of DEMO_TABLES) {
			const ok = await allowed(t);
			for (const k of before[t].demo) if (!after[t].demo.has(k)) expect(ok.has(k), `${t} ${k} should have been marked`).toBe(true);
		}
		expect(after.person.demo.has(edited.id)).toBe(false);
		expect(after.user.demo.size).toBe(10);
		expect(after.household.demo.size).toBe(30);
		const seed = await sone(`select value from setting where key = 'demo_seed'`);
		expect(seed?.value?.at).toBeTruthy();
	});
});

describe('Go live: the dry run, its conflicts, and the removal', () => {
	const NAME = 'mannascript_golive_remove';
	let actor: Actor;
	let realAdminId = '';
	const real: Record<string, string> = {};
	let demoPhotoKey = '';
	let demoDocKey = '';
	let realDocKey = '';

	beforeAll(async () => {
		({ actor, realAdminId } = await scratchChurch(NAME));
		const demoAdmin = await sone<{ id: string }>(`select id from "user" where email = 'admin@example.org'`);
		const demoHousehold = await sone<{ id: string; name: string }>(`select id, name from household where name = 'Demoford household'`);
		const demoVisitor = await sone<{ id: string }>(`select p.id from person p where p.demo and p.non_member_status = 'visitor' and p.household_role = 'head' limit 1`);
		const demoWorker = await sone<{ id: string }>(`select id from person where first_name = 'Demo' and last_name = 'Soul-winner'`);
		const demoMember = await sone<{ id: string }>(`select p.id from person p join membership_event m on m.person_id = p.id where p.demo and p.household_role = 'head' and m.type = 'received_letter' limit 1`);
		const fund = await sone<{ id: string }>(`select id from fund where code = 'TITHE'`);

		// A real household with a real person whose follow-up is assigned to a demo visitation worker.
		real.household = (await sone(`insert into household (name) values ('Truewell household') returning id`)).id;
		real.person = (await sone(`insert into person (first_name, last_name, household_id, household_role, non_member_status, follow_up_person_id, follow_up_step) values ('Grace', 'Truewell', $1, 'head', 'visitor', $2, 'Call about Sunday') returning id`, [real.household, demoWorker.id])).id;
		await sq(`insert into household_history (person_id, household_id, role, start_date) values ($1, $2, 'head', current_date)`, [real.person, real.household]);
		// A real person added to a demo household.
		real.inDemoHousehold = (await sone(`insert into person (first_name, last_name, household_id, household_role) values ('Lee', 'Newcomer', $1, 'other') returning id`, [demoHousehold.id])).id;
		// A real visit to a demo visitor, made while signed in as the demo administrator.
		real.visit = (await sone(`insert into visit (person_id, visit_date, outcomes, created_by) values ($1, current_date, '{visited}', $2) returning id`, [demoVisitor.id, demoAdmin.id])).id;
		// A real letter to a demo member.
		const tpl = await sone<{ id: string }>(`select id from letter_template where kind = 'plain'`);
		real.letterBatch = (await sone(`insert into letter_batch (template_id, template_version, per, person_ids, created_by) values ($1, 1, 'person', $2, $3) returning id`, [tpl.id, [demoMember.id, real.person], realAdminId])).id;
		real.letter = (await sone(`insert into letter_log (batch_id, template_id, template_version, person_id, person_ids, method, created_by) values ($1, $2, 1, $3, $4, 'printed', $5) returning id`, [real.letterBatch, tpl.id, demoMember.id, [demoMember.id], realAdminId])).id;
		// A real gift, on a real giving unit, in a demo fund.
		real.unit = (await sone(`insert into giving_unit (kind, household_id, name) values ('household', $1, 'Grace Truewell') returning id`, [real.household])).id;
		real.gift = (await sone(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, current_date, 2500, 'cash', 'manual') returning id`, [real.unit, fund.id])).id;
		// A real offering that a demo gift found its way into.
		real.batch = (await sone(`insert into giving_batch (batch_date, label, opened_by) values (current_date, 'Sunday morning', $1) returning id`, [realAdminId])).id;
		await sq(`update contribution set batch_id = $1 where id = (select id from contribution where demo and giving_unit_id is not null limit 1)`, [real.batch]);
		// A real tag on a demo person (the link goes; the tag stays).
		real.tag = (await sone(`insert into tag (name, name_key) values ('Needs a ride', 'needs a ride') returning id`)).id;
		await sq(`insert into person_tag (person_id, tag_id) values ($1, $2)`, [demoMember.id, real.tag]);
		// A demo person changed by hand since (as the migration leaves one: not marked).
		real.changed = (await sone(`update person set demo = false, updated_at = now() + interval '1 hour' where id = (select id from person where demo and last_name = 'Lookalike' and household_role = 'head') returning id`)).id;

		// Files: a demo person's photo, a demo document, and a real document on a demo person.
		const { storage } = await import('../../src/lib/server/storage');
		demoPhotoKey = '11111111-2222-4333-8444-555555555555';
		await storage().put(`photos/${demoPhotoKey}.jpg`, Buffer.from('demo photo'), 'image/jpeg');
		await storage().put(`photos/${demoPhotoKey}_t.jpg`, Buffer.from('demo thumb'), 'image/jpeg');
		await sq(`update person set photo_key = $1 where id = $2`, [demoPhotoKey, demoMember.id]);
		demoDocKey = 'documents/demo-certificate.pdf';
		realDocKey = 'documents/real-certificate.pdf';
		await storage().put(demoDocKey, Buffer.from('%PDF-1.4 demo'), 'application/pdf');
		await storage().put(realDocKey, Buffer.from('%PDF-1.4 real'), 'application/pdf');
		await sq(`insert into document (person_id, title, category, original_name, content_type, size, sha256, storage_key, demo) values ($1, 'Baptism certificate (sample)', 'Certificate', 'c.pdf', 'application/pdf', 13, 'x', $2, true)`, [demoMember.id, demoDocKey]);
		real.document = (await sone(`insert into document (person_id, title, category, original_name, content_type, size, sha256, storage_key) values ($1, 'Letter from the bank', 'Correspondence', 'b.pdf', 'application/pdf', 13, 'y', $2) returning id`, [demoMember.id, realDocKey])).id;
	}, 240_000);
	afterAll(() => dropScratch(NAME));

	it('the dry run counts what would go and lists every real record that touches a demo one', async () => {
		const { dryRun } = await import('../../src/lib/server/services/goLive');
		const d = await dryRun(actor);
		const count = (label: string) => d.counts.find((c) => c.label === label)?.count ?? 0;
		expect(count('households')).toBe(30);
		expect(count('people')).toBeGreaterThan(60);
		expect(count('gifts')).toBeGreaterThan(500);
		// The demo administrator made a real visit, so that account is closed instead; nine users go.
		expect(count('users')).toBe(9);
		expect(d.closedUsers).toEqual(['Demo Administrator']);
		expect(d.blockers).toEqual([]);
		expect(d.ready).toBe(false);
		const byId = (prefix: string) => d.conflicts.find((c) => c.id.startsWith(prefix));
		// Each relationship type.
		expect(byId(`person.household_id:${real.inDemoHousehold}`)).toMatchObject({ kind: 'household', choice: null });
		expect(byId(`person.household_id:${real.inDemoHousehold}`)!.options.map((o) => o.value)).toEqual(['new_household', 'keep', 'remove']);
		expect(byId(`visit.person_id:${real.visit}`)).toMatchObject({ kind: 'link' });
		expect(byId(`letter_log.person_id:${real.letter}`)).toMatchObject({ kind: 'link' });
		expect(byId(`contribution.fund_id:${real.gift}`)).toMatchObject({ kind: 'link', giving: true });
		expect(byId(`document.person_id:${real.document}`)).toMatchObject({ kind: 'link' });
		expect(byId(`mixed:giving_batch:${real.batch}`)).toMatchObject({ kind: 'mixed' });
		expect(byId(`changed:person:${real.changed}`)).toMatchObject({ kind: 'changed' });
		// A demo visitation worker on a real follow-up is cleared; a real tag on a demo person loses the link.
		expect(d.handled.some((h) => h.outcome === 'unlink' && h.text.startsWith('Grace Truewell is kept'))).toBe(true);
		expect(d.handled.some((h) => h.outcome === 'drop' && h.text.includes('tag on a person'))).toBe(true);
		// No em dashes in what the page shows.
		expect(JSON.stringify(d)).not.toContain('\u2014');
	});

	it('hides giving details from an administrator without a giving permission', async () => {
		const { dryRun } = await import('../../src/lib/server/services/goLive');
		const d = await dryRun({ ...actor, perms: new Set(['admin.settings', 'admin.users']) });
		const gift = d.conflicts.find((c) => c.id.startsWith(`contribution.fund_id:${real.gift}`))!;
		expect(gift.text).not.toMatch(/\$|Truewell|Tithes/);
		expect(JSON.stringify(d.conflicts)).not.toContain('$25.00');
	});

	it('refuses to remove until every conflict has a choice, and checks each choice against the dry run', async () => {
		const { removeDemo, saveChoices } = await import('../../src/lib/server/services/goLive');
		await expect(removeDemo(actor, { confirm: 'Example Baptist' })).rejects.toMatchObject({ status: 409 });
		await expect(saveChoices(actor, { choices: [{ id: 'visit.person_id:00000000-0000-4000-8000-000000000000', choice: 'keep' }] })).rejects.toMatchObject({ status: 409 });
		await expect(saveChoices(systemActor(['people.edit']), { choices: [] })).rejects.toMatchObject({ status: 403 });
	});

	it('keeping a demo record makes it real, which can raise a new choice', async () => {
		const { dryRun, saveChoices } = await import('../../src/lib/server/services/goLive');
		await saveChoices(actor, { choices: [{ id: `visit.person_id:${real.visit}`, choice: 'keep' }] });
		const d = await dryRun(actor);
		const visitor = await sone<{ id: string; household_id: string }>(`select p.id, p.household_id from visit v join person p on p.id = v.person_id where v.id = $1`, [real.visit]);
		expect(d.conflicts.find((c) => c.id.startsWith(`visit.person_id:${real.visit}`))).toBeUndefined();
		// The kept visitor lives in a demo household: now a real person in a demo household.
		expect(d.conflicts.find((c) => c.id === `person.household_id:${visitor.id}`)?.kind).toBe('household');
		real.keptVisitor = visitor.id;
	});

	it('removes exactly the demo data after a backup, keeps every real row, and deletes the demo files', async () => {
		const { dryRun, saveChoices, removeDemo } = await import('../../src/lib/server/services/goLive');
		await saveChoices(actor, {
			choices: [
				{ id: `person.household_id:${real.inDemoHousehold}`, choice: 'new_household' },
				{ id: `person.household_id:${real.keptVisitor}`, choice: 'new_household' },
				{ id: `letter_log.person_id:${real.letter}`, choice: 'remove' },
				{ id: `contribution.fund_id:${real.gift}`, choice: 'keep' },
				{ id: `document.person_id:${real.document}`, choice: 'remove' },
				{ id: `mixed:giving_batch:${real.batch}`, choice: 'remove' },
				{ id: `changed:person:${real.changed}`, choice: 'remove' }
			]
		});
		let d = await dryRun(actor);
		// Removing the hand-changed person raises choices for what was theirs; remove those too.
		for (let i = 0; i < 5 && d.conflicts.some((c) => !c.choice); i++) {
			await saveChoices(actor, { choices: d.conflicts.filter((c) => !c.choice).map((c) => ({ id: c.id, choice: c.options.some((o) => o.value === 'new_household') ? 'new_household' : 'remove' })) });
			d = await dryRun(actor);
		}
		expect(d.conflicts.filter((c) => !c.choice)).toEqual([]);
		expect(d.ready).toBe(true);

		const before = await snapshot();
		const removedOnPurpose = new Set([real.letter, real.document, real.changed]);
		await expect(removeDemo(actor, { confirm: 'Example' })).rejects.toMatchObject({ status: 400 });
		const backupsBefore = await readdir(process.env.BACKUP_DIR!).catch(() => [] as string[]);
		const auditFrom = Number((await sone<{ n: number }>('select coalesce(max(id), 0)::int as n from audit_log')).n);
		const r = await removeDemo(actor, { confirm: 'example baptist' });
		expect(r.backup).toMatch(/^mannascript-\d{8}-\d{6}-pre-go-live$/);
		const backupsAfter = await readdir(process.env.BACKUP_DIR!);
		expect(backupsAfter.filter((f) => !backupsBefore.includes(f))).toContain(`${r.backup}.dump`);

		const after = await snapshot();
		for (const t of DEMO_TABLES) {
			expect(after[t].demo.size, `${t} still has demo rows`).toBe(0);
			for (const k of before[t].real) if (!removedOnPurpose.has(k) && !(t === 'person_tag' || t === 'household_history')) expect(after[t].real.has(k), `${t} ${k} was real and is gone`).toBe(true);
		}
		// The kept fund and visitor are real now; the two real people moved to new households.
		const gift = await sone(`select c.id, f.name, f.demo from contribution c join fund f on f.id = c.fund_id where c.id = $1`, [real.gift]);
		expect(gift).toMatchObject({ name: 'Tithes and offerings', demo: false });
		const moved = await sq(`select p.id, h.name, p.household_role from person p join household h on h.id = p.household_id where p.id = any($1)`, [[real.inDemoHousehold, real.keptVisitor]]);
		expect(moved).toHaveLength(2);
		expect(await sone(`select count(*)::int as n from visit where id = $1`, [real.visit])).toEqual({ n: 1 });
		// The real follow-up stays, with no one assigned; the real tag stays, without the demo person.
		expect(await sone(`select follow_up_person_id, follow_up_step from person where id = $1`, [real.person])).toEqual({ follow_up_person_id: null, follow_up_step: 'Call about Sunday' });
		expect(await sone(`select count(*)::int as n from tag where id = $1`, [real.tag])).toEqual({ n: 1 });
		// The real letter request keeps the real person only; the real offering is kept without the demo gift.
		expect((await sone(`select person_ids from letter_batch where id = $1`, [real.letterBatch])).person_ids).toEqual([real.person]);
		expect(await sone(`select count(*)::int as n from contribution where batch_id = $1`, [real.batch])).toEqual({ n: 0 });
		// The demo administrator did real work: closed, not deleted. The others are gone, with their sessions.
		const users = await sq(`select name, deleted_at is not null as closed, demo from "user" order by name`);
		expect(users.filter((u) => u.closed).map((u) => u.name)).toEqual(['Demo Administrator']);
		expect(users.filter((u) => !u.closed).map((u) => u.name)).toEqual(['Real Office Admin']);

		// One audit row, with the counts and the backup's name.
		const rows = await sq(`select * from audit_log where id > $1 and entity = 'demo'`, [auditFrom]);
		expect(rows).toHaveLength(1);
		expect(rows[0].meta.backup).toBe(r.backup);
		expect(rows[0].meta.counts.person).toBeGreaterThan(60);

		// The demo files and the removed real document's file are gone; nothing else was touched.
		const { storage } = await import('../../src/lib/server/storage');
		expect(await storage().stat(`photos/${demoPhotoKey}.jpg`)).toBeNull();
		expect(await storage().stat(`photos/${demoPhotoKey}_t.jpg`)).toBeNull();
		expect(await storage().stat(demoDocKey)).toBeNull();
		expect(await storage().stat(realDocKey)).toBeNull();
	});

	it('afterwards says the demo data was removed, and running it again finds nothing', async () => {
		const { dryRun, removeDemo, computePlan } = await import('../../src/lib/server/services/goLive');
		const { db } = await import('../../src/lib/server/db');
		const d = await dryRun(actor);
		expect(d.removed?.backup).toMatch(/pre-go-live$/);
		const plan = await computePlan(db);
		expect([...plan.doomed.values()].reduce((n, s) => n + s.size, 0)).toBe(0);
		expect(plan.pending).toEqual([]);
		await expect(removeDemo(actor, { confirm: 'Example Baptist' })).rejects.toMatchObject({ status: 409 });
		const { readiness } = await import('../../src/lib/server/services/readiness');
		const demo = (await readiness()).find((c) => c.key === 'demo')!;
		expect(demo.status).toBe('ok');
		expect(demo.detail[0]).toMatch(/^None present\. Removed /);
	});
});

describe('Go live: stops before anything changes', () => {
	const NAME = 'mannascript_golive_guard';
	let actor: Actor;
	beforeAll(async () => {
		({ actor } = await scratchChurch(NAME));
	}, 240_000);
	afterAll(() => dropScratch(NAME));

	it('a demo account cannot remove the demo data, and a failed backup removes nothing', async () => {
		const { dryRun, removeDemo } = await import('../../src/lib/server/services/goLive');
		const demoAdmin = await sone<{ id: string; name: string }>(`select id, name from "user" where email = 'admin@example.org'`);
		const asDemo = { ...actor, userId: demoAdmin.id, name: demoAdmin.name };
		expect((await dryRun(asDemo)).blockers[0]).toMatch(/signed in with a demo account/);
		await expect(removeDemo(asDemo, { confirm: 'Example Baptist' })).rejects.toMatchObject({ status: 409 });

		const people = Number((await sone(`select count(*)::int as n from person where demo`)).n);
		const dump = process.env.PG_DUMP_BIN;
		process.env.PG_DUMP_BIN = '/nonexistent/pg_dump';
		try {
			await expect(removeDemo(actor, { confirm: 'Example Baptist' })).rejects.toMatchObject({ status: 500 });
		} finally {
			if (dump === undefined) delete process.env.PG_DUMP_BIN;
			else process.env.PG_DUMP_BIN = dump;
		}
		expect(Number((await sone(`select count(*)::int as n from person where demo`)).n)).toBe(people);
	});
});

describe('Settings, Go live over HTTP', () => {
	it('is for administrators only', async () => {
		const admin = await as('administrator');
		const page = await admin.fetch('/settings/go-live', { headers: { accept: 'text/html' } });
		expect(page.status).toBe(200);
		const html = await page.text();
		expect(html).toContain('Ready to go live?');
		expect(html).toContain('No demo data was found.');
		for (const role of ['clerk', 'treasurer', 'pastor'] as const) {
			const c = await as(role);
			expect((await c.fetch('/settings/go-live', { headers: { accept: 'text/html' } })).status, role).toBe(403);
			expect((await c.get('/api/v1/go-live')).status, role).toBe(403);
			expect((await c.put('/api/v1/go-live/choices', { reset: true })).status, role).toBe(403);
			expect((await c.post('/api/v1/go-live/remove', { confirm: 'x' })).status, role).toBe(403);
			expect((await c.put('/api/v1/go-live/checks/email', { dismissed: true })).status, role).toBe(403);
		}
	});

	it('shows each check, and a dismissal is audited and counts toward the badge', async () => {
		const admin = await as('administrator');
		const r = await admin.get('/api/v1/go-live');
		expect(r.status).toBe(200);
		const checks = r.body.checks as { key: string; status: string; dismissed: unknown }[];
		expect(checks.map((c) => c.key)).toEqual(['demo', 'seed_demo', 'two_factor', 'email', 'backups', 'storage', 'https', 'church', 'users', 'import']);
		expect(checks.find((c) => c.key === 'demo')!.status).toBe('ok');
		expect(checks.find((c) => c.key === 'seed_demo')!.status).toBe('ok');
		expect(checks.find((c) => c.key === 'https')!.status).toBe('stop');
		const open = checks.filter((c) => c.status !== 'ok' && !c.dismissed).length;
		const from = await maxAuditId();
		expect((await admin.put('/api/v1/go-live/checks/https', { dismissed: true })).status).toBe(200);
		const audit = (await auditSince(from)).filter((a) => a.entity === 'readiness');
		expect(audit).toHaveLength(1);
		expect(audit[0].entity_id).toBe('https');
		const now = (await admin.get('/api/v1/go-live')).body.checks as typeof checks;
		expect(now.filter((c) => c.status !== 'ok' && !c.dismissed).length).toBe(open - 1);
		expect(now.find((c) => c.key === 'https')!.dismissed).toMatchObject({ by: 'Test Admin' });
		expect((await admin.put('/api/v1/go-live/checks/https', { dismissed: false })).status).toBe(200);
		expect((await admin.put('/api/v1/go-live/checks/nope', { dismissed: true })).status).toBe(404);
		expect((await admin.put('/api/v1/go-live/by-hand', { byHand: true })).status).toBe(200);
		const after = (await admin.get('/api/v1/go-live')).body.checks.find((c: { key: string }) => c.key === 'import');
		expect(after.status).toBe('ok');
		expect((await admin.put('/api/v1/go-live/by-hand', { byHand: false })).status).toBe(200);
	});

	it('marking a user as staff without a person clears them from the Users item', async () => {
		const admin = await as('administrator');
		const id = (await admin.post('/api/v1/users', { name: 'Outside Secretary', email: 'outside-secretary@test.example', password: 'secretary-pass-1', roleKeys: ['clerk'] })).body.user.id;
		const usersItem = async () => (await admin.get('/api/v1/go-live')).body.checks.find((c: { key: string }) => c.key === 'users');
		expect((await usersItem()).detail.join(' ')).toContain('Outside Secretary');
		expect((await admin.patch(`/api/v1/users/${id}`, { staffWithoutPerson: true })).status).toBe(200);
		expect((await usersItem()).detail.join(' ')).not.toContain('Outside Secretary');
	});
});
