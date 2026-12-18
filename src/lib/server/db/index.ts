import pg from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema';
import { config } from '../config';
import { sessionOptions } from './timezone';

// DATE columns come back as 'YYYY-MM-DD' strings, never as JS Dates shifted by time zone.
pg.types.setTypeParser(1082, (v) => v);

export type DB = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];
export type Q = DB | Tx;

const g = globalThis as unknown as { __msPool?: pg.Pool; __msDb?: DB };

export function getPool(): pg.Pool {
	if (!g.__msPool) {
		// The session runs in the church's time zone (TZ), so current_date and now()::date agree with today().
		g.__msPool = new pg.Pool({ connectionString: config.databaseUrl, max: 10, options: sessionOptions() });
		g.__msPool.on('error', (err) => console.error('[db] idle client error', err.message));
	}
	return g.__msPool;
}

export function getDb(): DB {
	if (!g.__msDb) g.__msDb = drizzle(getPool(), { schema, casing: 'snake_case' });
	return g.__msDb;
}

export const db: DB = new Proxy({} as DB, {
	get(_t, prop) {
		const real = getDb() as unknown as Record<string | symbol, unknown>;
		const v = real[prop];
		return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(real) : v;
	}
});

export async function closeDb() {
	if (g.__msPool) {
		await g.__msPool.end();
		g.__msPool = undefined;
		g.__msDb = undefined;
	}
}

export { schema };
