// Runs database migrations as the table owner, then gives the app its own limited login.
//
// The app never connects as the owner. Its role cannot alter tables, so it cannot switch off the
// audit log trigger, and it holds only SELECT and INSERT on audit_log.
//
// In Docker this runs once per start in the `migrate` service:  node scripts/migrate.mjs
// Environment: DATABASE_OWNER_URL, APP_DB_USER, APP_DB_PASSWORD, MIGRATIONS_DIR (optional).
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

/**
 * @param {{ ownerUrl: string, appUser?: string, appPassword?: string, migrationsDir?: string }} opts
 */
export async function migrateAndGrant(opts) {
	const migrationsFolder = opts.migrationsDir ?? path.resolve(process.env.MIGRATIONS_DIR ?? 'drizzle');
	const client = new pg.Client({ connectionString: opts.ownerUrl });
	await client.connect();
	try {
		// Serialize concurrent starts.
		await client.query('select pg_advisory_lock(727274)');
		await migrate(drizzle(client), { migrationsFolder });
		if (opts.appUser) await grantApp(client, opts.appUser, opts.appPassword);
	} finally {
		await client.query('select pg_advisory_unlock(727274)').catch(() => {});
		await client.end();
	}
}

/** @param {pg.Client} c @param {string} user @param {string | undefined} password */
async function grantApp(c, user, password) {
	const id = c.escapeIdentifier(user);
	const exists = (await c.query('select 1 from pg_roles where rolname = $1', [user])).rowCount;
	if (!exists) {
		if (!password) throw new Error('APP_DB_PASSWORD is required to create the app database user');
		await c.query(`create role ${id} login password ${c.escapeLiteral(password)} nosuperuser nocreaterole nocreatedb noinherit`);
	} else if (password) {
		await c.query(`alter role ${id} login password ${c.escapeLiteral(password)} nosuperuser nocreaterole nocreatedb`);
	}
	const db = c.escapeIdentifier((await c.query('select current_database() as d')).rows[0].d);
	await c.query(`
		grant connect, temporary on database ${db} to ${id};
		-- pg-boss keeps its job tables in its own schema, which it creates and owns.
		grant create on database ${db} to ${id};
		grant usage on schema public to ${id};
		grant select, insert, update, delete on all tables in schema public to ${id};
		grant usage, select, update on all sequences in schema public to ${id};
		revoke update, delete, truncate, references, trigger on audit_log from ${id};
		grant usage on schema drizzle to ${id};
		grant select on all tables in schema drizzle to ${id};
		grant select on all sequences in schema drizzle to ${id};
	`);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
	const ownerUrl = process.env.DATABASE_OWNER_URL;
	if (!ownerUrl) {
		console.error('DATABASE_OWNER_URL is not set');
		process.exit(1);
	}
	migrateAndGrant({ ownerUrl, appUser: process.env.APP_DB_USER, appPassword: process.env.APP_DB_PASSWORD })
		.then(() => console.log('[migrate] database is up to date'))
		.catch((e) => {
			console.error('[migrate] failed:', e.message);
			process.exit(1);
		});
}
