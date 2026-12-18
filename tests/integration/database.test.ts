import { describe, it, expect, afterAll } from 'vitest';
import pg from 'pg';
import { q, one } from '../helpers/db';

const owner = new pg.Pool({ connectionString: process.env.TEST_DATABASE_OWNER_URL, max: 1 });
afterAll(() => owner.end());

describe('migrations', () => {
	it('apply to an empty database and create every table', async () => {
		const journal = await one<{ n: number }>('select count(*)::int as n from drizzle.__drizzle_migrations');
		expect(journal.n).toBeGreaterThanOrEqual(2);
		const tables = (await q(`select table_name from information_schema.tables where table_schema = 'public'`)).map((r) => r.table_name);
		for (const t of ['person', 'household', 'membership_event', 'spiritual_record', 'giving_unit', 'envelope_assignment', 'fund', 'contribution', 'audit_log', 'role', 'user', 'session']) {
			expect(tables).toContain(t);
		}
	});
});

describe('the app database user', () => {
	it('is not a superuser and owns no tables', async () => {
		const me = await one(`select rolsuper, rolcreaterole from pg_roles where rolname = current_user`);
		expect(me.rolsuper).toBe(false);
		expect(me.rolcreaterole).toBe(false);
		const owned = await one<{ n: number }>(`select count(*)::int as n from pg_tables where schemaname = 'public' and tableowner = current_user`);
		expect(owned.n).toBe(0);
	});

	it('cannot update, delete, truncate or switch off the audit log', async () => {
		await q(`insert into audit_log (action, entity) values ('create', 'test')`);
		const attempts = [
			`update audit_log set action = 'changed'`,
			`delete from audit_log`,
			`truncate audit_log`,
			`alter table audit_log disable trigger all`,
			`drop trigger audit_log_no_update_delete on audit_log`
		];
		for (const sql of attempts) {
			await expect(q(sql), sql).rejects.toThrow(/permission denied|must be owner|append-only/);
		}
	});

	it('keeps the trigger even for the owner', async () => {
		await expect(owner.query(`update audit_log set action = 'changed'`)).rejects.toThrow(/append-only/);
		await expect(owner.query(`delete from audit_log`)).rejects.toThrow(/append-only/);
		await expect(owner.query(`truncate audit_log`)).rejects.toThrow(/append-only/);
	});
});

describe('contributions', () => {
	it('accept negative amounts for refunds and corrections', async () => {
		const f = await one(`insert into fund (name) values ('Correction test fund') returning id`);
		const c = await one(
			`insert into contribution (fund_id, gift_date, amount_cents, method, source) values ($1, '2026-01-04', -2500, 'other', 'test') returning amount_cents`,
			[f.id]
		);
		expect(Number(c.amount_cents)).toBe(-2500);
		await q('delete from contribution where fund_id = $1', [f.id]);
		await q('delete from fund where id = $1', [f.id]);
	});
});
