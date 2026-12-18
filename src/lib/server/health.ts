/**
 * /healthz: is the app up, can it reach the database, how old is the last backup, which version.
 * No sign-in, and nothing about the church or its people. Limited to 60 requests a minute per client.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { db } from './db';

let version: string | null = null;
export function appVersion() {
	if (version === null) {
		try {
			version = String(JSON.parse(readFileSync(path.resolve('package.json'), 'utf8')).version ?? 'unknown');
		} catch {
			version = 'unknown';
		}
	}
	return version;
}

const LIMIT = 60;
const hits = new Map<string, { n: number; start: number }>();

/** True when this client has asked too often in the last minute. */
export function healthLimited(ip: string | null, now = Date.now()) {
	const key = ip ?? 'unknown';
	const h = hits.get(key);
	if (!h || now - h.start > 60_000) {
		hits.set(key, { n: 1, start: now });
		if (hits.size > 10_000) for (const [k, v] of hits) if (now - v.start > 60_000) hits.delete(k);
		return false;
	}
	h.n++;
	return h.n > LIMIT;
}

export async function health() {
	let dbOk = false;
	let lastBackupAgeHours: number | null = null;
	try {
		await db.execute(sql`select 1`);
		dbOk = true;
		const [r] = (await db.execute<{ at: string | null }>(sql`select max(at) as at from audit_log where action = 'backup'`)).rows;
		if (r?.at) lastBackupAgeHours = Math.round(((Date.now() - new Date(r.at).getTime()) / 3600_000) * 10) / 10;
	} catch {
		dbOk = false;
	}
	return { ok: dbOk, db: dbOk, lastBackupAgeHours, version: appVersion() };
}
