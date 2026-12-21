/**
 * Client-safe wording for the Users list and a user's page: when someone was last active, and what
 * their roles let them do, in plain words.
 */
import type { Permission } from '#lib/permissions';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-20" for an instant, in a time zone (the process's own when none is given). */
function dayKey(d: Date, timeZone?: string) {
	const p = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
	const v = (t: string) => p.find((x) => x.type === t)!.value;
	return `${v('year')}-${v('month')}-${v('day')}`;
}

function dayBefore(key: string) {
	const d = new Date(key + 'T12:00:00Z');
	d.setUTCDate(d.getUTCDate() - 1);
	return d.toISOString().slice(0, 10);
}

/** "2:14 pm" */
export function clockTime(d: Date, timeZone?: string) {
	return new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(d).replace(/\s?AM$/, ' am').replace(/\s?PM$/, ' pm');
}

/**
 * The Last active column: "Active now" (under 5 minutes), "Today, 2:14 pm", "Yesterday", "Dec 12" (and
 * the year when it isn't this year). With no activity at all: "Invite not used" when an invite link is
 * waiting, "Invite expired" when the last one ran out unused, otherwise "Never signed in".
 */
export function lastActiveText(at: Date | string | null | undefined, now: Date, opts: { invite?: boolean | 'pending' | 'expired'; timeZone?: string } = {}): string {
	if (!at) return opts.invite === 'expired' ? 'Invite expired' : opts.invite ? 'Invite not used' : 'Never signed in';
	const d = typeof at === 'string' ? new Date(at) : at;
	if (now.getTime() - d.getTime() < 5 * 60_000) return 'Active now';
	const day = dayKey(d, opts.timeZone);
	const today = dayKey(now, opts.timeZone);
	if (day === today) return `Today, ${clockTime(d, opts.timeZone)}`;
	if (day === dayBefore(today)) return 'Yesterday';
	const [y, m, dd] = day.split('-').map(Number);
	return `${MONTHS[m - 1]} ${dd}${String(y) === today.slice(0, 4) ? '' : `, ${y}`}`;
}

/** What a set of permissions allows, as short yes or no lines for a user's page. */
export function accessSummary(perms: Iterable<string>): { label: string; yes: boolean }[] {
	const p = new Set(perms);
	const has = (...x: Permission[]) => x.some((k) => p.has(k));
	return [
		{ label: 'Can see giving', yes: has('giving.view') },
		{ label: 'Can enter gifts', yes: has('giving.entry', 'giving.batch') },
		{ label: 'Pastoral notes', yes: has('pastoral.view') },
		{ label: 'Can change the church book', yes: has('people.edit') },
		{ label: 'Can manage users', yes: has('admin.users') },
		{ label: 'Church settings', yes: has('admin.settings') },
		{ label: 'Audit log', yes: has('audit.view') }
	];
}

/** "Can see giving: yes. Pastoral notes: no." */
export function accessSentence(perms: Iterable<string>) {
	return accessSummary(perms)
		.map((x) => `${x.label}: ${x.yes ? 'yes' : 'no'}.`)
		.join(' ');
}
