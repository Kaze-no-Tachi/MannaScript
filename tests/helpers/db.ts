import pg from 'pg';

pg.types.setTypeParser(1082, (v) => v);
let pool: pg.Pool | null = null;

/** Direct database access for test setup and assertions. */
export function testDb() {
	if (!pool) pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
	return pool;
}

export async function q<T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []) {
	return (await testDb().query<T>(text, params)).rows;
}

export async function one<T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []) {
	return (await q<T>(text, params))[0];
}

export async function count(table: string, where = 'true', params: unknown[] = []) {
	const r = await one<{ n: number }>(`select count(*)::int as n from ${table} where ${where}`, params);
	return r.n;
}

export async function maxAuditId() {
	const r = await one<{ id: number | null }>('select max(id)::int as id from audit_log');
	return r.id ?? 0;
}

export async function auditSince(id: number) {
	return q('select * from audit_log where id > $1 order by id', [id]);
}
