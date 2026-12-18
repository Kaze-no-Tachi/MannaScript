import { describe, it, expect } from 'vitest';
import { sessionOptions, sessionTimeZone } from '../../src/lib/server/db/timezone';

describe('the database session time zone', () => {
	it('uses the given zone, as Postgres startup options', () => {
		expect(sessionTimeZone('America/Chicago')).toBe('America/Chicago');
		expect(sessionOptions('America/Chicago')).toBe('-c TimeZone=America/Chicago');
		expect(sessionTimeZone('  America/Indiana/Indianapolis ')).toBe('America/Indiana/Indianapolis');
	});

	it('follows the Node process time zone (TZ) by default, so SQL and today() agree', () => {
		expect(sessionTimeZone()).toBe(sessionTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone));
	});

	it('falls back to UTC for a zone that is unknown or could smuggle in other options', () => {
		expect(sessionTimeZone('Mars/Olympus_Mons')).toBe('UTC');
		expect(sessionTimeZone('America/Chicago -c statement_timeout=1')).toBe('UTC');
		expect(sessionTimeZone('')).toBe('UTC');
	});
});
