/**
 * The Sunday school tables become groups. Migrate a scratch database to just before the change, fill the
 * old tables, finish the migrations, and check that every class, teacher and enrollment came across.
 */
import { describe, it, expect } from 'vitest';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { migrateAndGrant } from '../../scripts/migrate.mjs';

const DB = 'mannascript_migration_check';

async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>) {
	const c = new pg.Client({ connectionString: url });
	await c.connect();
	try {
		return await fn(c);
	} finally {
		await c.end();
	}
}

describe('groups migration', () => {
	it('keeps every class, teacher and enrollment (counts before equal counts after)', async () => {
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
			const cut = journal.entries.findIndex((e: { tag: string }) => e.tag === '0011_groups');
			expect(cut).toBeGreaterThan(0);
			await writeFile(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, cut) }));
			await migrateAndGrant({ ownerUrl: url, migrationsDir: dir });

			const before = await withClient(url, async (c) => {
				await c.query(`insert into "user" (id, name, email) values ('u-teacher-1', 'Sample Teacher', 'teacher-1@test.example'), ('u-teacher-2', 'Other Teacher', 'teacher-2@test.example')`);
				const kids = await c.query(`insert into person (first_name, last_name) select 'Child' || g, 'Migrated' from generate_series(1, 7) g returning id`);
				const cls = await c.query(`insert into ss_class (name) values ('Juniors'), ('Primaries') returning id`);
				const [a, b] = cls.rows.map((r) => r.id);
				await c.query(`insert into ss_class_teacher (class_id, user_id) values ($1, 'u-teacher-1'), ($2, 'u-teacher-2'), ($2, 'u-teacher-1')`, [a, b]);
				for (const [i, k] of kids.rows.entries()) await c.query(`insert into ss_enrollment (class_id, person_id) values ($1, $2)`, [i < 4 ? a : b, k.id]);
				const n = async (t: string) => Number((await c.query(`select count(*) from ${t}`)).rows[0].count);
				return { classes: await n('ss_class'), teachers: await n('ss_class_teacher'), enrollments: await n('ss_enrollment'), ids: cls.rows.map((r) => r.id).sort() };
			});

			await writeFile(journalPath, JSON.stringify(journal));
			await migrateAndGrant({ ownerUrl: url, migrationsDir: dir });

			const after = await withClient(url, async (c) => {
				const n = async (sql: string) => Number((await c.query(sql)).rows[0].count);
				return {
					classes: await n(`select count(*) from "group" where kind = 'class' and takes_attendance`),
					teachers: await n(`select count(*) from group_member where role = 'leader' and user_id is not null`),
					enrollments: await n(`select count(*) from group_member where role = 'member' and person_id is not null`),
					ids: (await c.query(`select id from "group" order by id`)).rows.map((r) => r.id).sort(),
					// The old class tables are gone (ss_department and ss_report, added later, are new Sunday school tables).
					oldTables: await n(`select count(*) from information_schema.tables where table_name in ('ss_class', 'ss_class_teacher', 'ss_enrollment')`)
				};
			});
			expect(after).toEqual({ classes: before.classes, teachers: before.teachers, enrollments: before.enrollments, ids: before.ids, oldTables: 0 });
		} finally {
			await rm(dir, { recursive: true, force: true });
			await withClient(admin, (c) => c.query(`drop database if exists ${DB} with (force)`));
		}
	});
});
