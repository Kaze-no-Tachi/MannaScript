import { describe, it, expect } from 'vitest';
import pg from 'pg';
import { as } from '../helpers/session';
import { one, count, q } from '../helpers/db';
import { makePerson } from '../helpers/fixtures';
import { migrateAndGrant } from '../../scripts/migrate.mjs';
import { restoreBackupRaw } from '../../src/lib/server/services/backup';
import { systemActor } from '../../src/lib/server/actor';
import { closeDb } from '../../src/lib/server/db';

const TABLES = ['person', 'household', 'household_history', 'relationship', 'membership_event', 'spiritual_record', 'giving_unit', 'envelope_assignment', 'fund', 'contribution', 'user', 'role', 'user_role', 'account', 'two_factor', 'custom_field'];

async function snapshot() {
	const counts: Record<string, number> = {};
	for (const t of TABLES) counts[t] = await count(`"${t}"`);
	const sum = async (t: string) => (await one(`select md5(coalesce(string_agg(x::text, '|' order by x.id), '')) as h from ${t} x`)).h;
	return { counts, people: await sum('person'), contributions: await sum('contribution') };
}

describe('backup and restore', () => {
	it('backs up, survives a wiped database, and restores identical people and contributions', async () => {
		// Data of its own to protect (other test files use the sample imports).
		const t = await as('treasurer');
		const person = await makePerson({ firstName: 'Backedup' });
		const fund = await t.post('/api/v1/funds', { name: 'Backup test fund ' + Date.now() });
		const unit = await t.post('/api/v1/giving-units', { kind: 'individual', personId: person.id, name: 'Backedup giver', envelopeNumber: 'B1', startDate: '2026-01-01' });
		for (const [d, c] of [['2026-01-04', 2500], ['2026-01-11', -500], ['2026-01-18', 10000]] as const) {
			await q(
				`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source, envelope_number) values ($1, $2, $3, $4, 'cash', 'test', 'B1')`,
				[unit.body.id, fund.body.id, d, c]
			);
		}
		expect(await count('contribution')).toBeGreaterThan(0);

		const admin = await as('administrator');
		const made = await admin.post('/api/v1/backups');
		expect(made.status).toBe(201);
		const before = await snapshot();

		// Wipe: drop everything, then set up an empty database the way a fresh install would.
		const owner = new pg.Client({ connectionString: process.env.TEST_DATABASE_OWNER_URL });
		await owner.connect();
		await owner.query('drop schema public cascade; drop schema drizzle cascade; create schema public;');
		await owner.end();
		await migrateAndGrant({ ownerUrl: process.env.TEST_DATABASE_OWNER_URL!, appUser: process.env.APP_DB_USER, appPassword: process.env.APP_DB_PASSWORD, migrationsDir: 'drizzle' });
		expect(await count('person')).toBe(0);

		await restoreBackupRaw(made.body.name, systemActor(['admin.settings']));
		await closeDb();
		const after = await snapshot();
		expect(after.counts).toEqual(before.counts);
		expect(after.people).toBe(before.people);
		expect(after.contributions).toBe(before.contributions);
		expect(await count('audit_log', "action = 'restore'")).toBe(1);
		expect(await count('session')).toBe(0);
	});

	it('keeps audit rows written after the backup when restoring', async () => {
		const admin = await as('administrator', true);
		const made = await admin.post('/api/v1/backups');
		const fresh = await as('clerk', true);
		const p = (await fresh.post('/api/v1/people', { firstName: 'Afterbackup', lastName: 'Testperson' })).body;
		const created = await one(`select id from audit_log where entity = 'person' and entity_id = $1 and action = 'create'`, [p.id]);
		expect((await admin.post(`/api/v1/backups/${made.body.name}/restore`, { confirm: 'wrong' })).status).toBe(400);
		const r = await admin.post(`/api/v1/backups/${made.body.name}/restore`, { confirm: made.body.name });
		expect(r.status).toBe(200);
		expect(r.body.safetyBackup).toMatch(/pre-restore/);
		expect(await count('person', 'id = $1', [p.id])).toBe(0);
		expect(await count('audit_log', 'id = $1', [created.id])).toBe(1);
		expect((await admin.get('/api/v1/me')).status).toBe(401);
	});

	it('lists backups for administrators only and never to the clerk', async () => {
		const admin = await as('administrator', true);
		const list = await admin.get('/api/v1/backups');
		expect(list.status).toBe(200);
		expect(list.body.backups.length).toBeGreaterThanOrEqual(2);
		expect(list.body.retentionDays).toBe(30);
		const clerk = await as('clerk', true);
		expect((await clerk.get('/api/v1/backups')).status).toBe(403);
		expect((await clerk.post('/api/v1/backups')).status).toBe(403);
		expect((await clerk.post(`/api/v1/backups/${list.body.backups[0].name}/restore`, { confirm: list.body.backups[0].name })).status).toBe(403);
	});
});
