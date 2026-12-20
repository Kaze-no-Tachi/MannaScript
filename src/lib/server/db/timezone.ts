/**
 * The Postgres session time zone. Without it the session runs in UTC, so current_date and now()::date
 * roll over to tomorrow at 6 pm Central while the app's own today() (the process time zone, TZ) still
 * says today. Every connection the app opens starts in the same zone as the Node process instead:
 * TZ (America/Chicago in docker-compose.yml), or the machine's zone when TZ is unset.
 */
const SAFE = /^[A-Za-z0-9_+\-/]+$/;

function valid(tz: string) {
	if (!SAFE.test(tz)) return false;
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: tz });
		return true;
	} catch {
		return false;
	}
}

/** The zone the database session should use: the given one, else the Node process's own, else UTC. */
export function sessionTimeZone(tz: string = Intl.DateTimeFormat().resolvedOptions().timeZone): string {
	const name = (tz ?? '').trim();
	return name && valid(name) ? name : 'UTC';
}

/** libpq startup options that set the session time zone (pg.Pool's `options`). */
export function sessionOptions(tz?: string): string {
	return `-c TimeZone=${sessionTimeZone(tz)}`;
}
