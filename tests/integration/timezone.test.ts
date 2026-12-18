/** "Today" in SQL follows the church's time zone (TZ), not UTC, so an evening in Indiana is still today. */
import { describe, it, expect, afterAll } from 'vitest';
import pg from 'pg';
import { getPool } from '../../src/lib/server/db';
import { sessionOptions, sessionTimeZone } from '../../src/lib/server/db/timezone';
import { today } from '../../src/lib/server/services/common';

const chicago = new pg.Client({ connectionString: process.env.DATABASE_URL, options: sessionOptions('America/Chicago') });

afterAll(async () => {
	await chicago.end().catch(() => {});
});

describe('the database session time zone', () => {
	it('is the app process time zone on every app connection, and current_date matches today()', async () => {
		const { rows } = await getPool().query<{ tz: string; d: string }>(`select current_setting('TimeZone') as tz, current_date::text as d`);
		expect(rows[0].tz).toBe(sessionTimeZone());
		expect(rows[0].d).toBe(today());
	});

	it('keeps 7 pm and 11:30 pm Central on the same day, where a UTC session would say tomorrow', async () => {
		await chicago.connect();
		const { rows } = await chicago.query<{ tz: string; evening: string; late: string; morning: string }>(`select
			current_setting('TimeZone') as tz,
			('2026-12-19 01:00:00+00'::timestamptz)::date::text as evening,
			('2026-12-19 05:30:00+00'::timestamptz)::date::text as late,
			('2026-12-19 06:00:00+00'::timestamptz)::date::text as morning`);
		expect(rows[0]).toEqual({ tz: 'America/Chicago', evening: '2026-12-18', late: '2026-12-18', morning: '2026-12-19' });
		// Daylight time: 7 pm CDT on July 4 is midnight UTC on July 5.
		const summer = await chicago.query<{ d: string }>(`select ('2026-07-05 00:00:00+00'::timestamptz)::date::text as d`);
		expect(summer.rows[0].d).toBe('2026-07-04');
	});
});
