/**
 * The menu.
 *
 * Planned features show now, marked Soon (`soon: true`), so the church sees where MannaScript is going.
 * A Soon link opens /soon/<slug> (its summary, nothing else), comes after the real links in its group,
 * never counts toward any badge, never appears in global search or the MCP tools list, and hides when
 * the church turns off "Show coming soon features in the menu" (Settings, Church details).
 *
 * When a feature ships, its prompt removes `soon: true` and `summary`, gives the link its real href,
 * and adds the slug to SHIPPED below so the old /soon/<slug> address redirects to the real page.
 */
import type { Permission } from './permissions';
import type { IconName } from './icons';

export type CountKey = 'visitors' | 'followUp' | 'spiritual' | 'offerings' | 'gifts' | 'users' | 'backups' | 'storage' | 'reports' | 'goLive';

export interface NavLink {
	href: string;
	label: string;
	icon: IconName;
	/** Shows only for users holding one of these; empty means everyone. The server checks again on every request. */
	any: Permission[];
	/** One line for the group's landing page. */
	blurb: string;
	count?: CountKey;
	/** What a screen reader hears after the number: "Visitors, 3 need a visit". */
	countText?: string;
	/** Planned, not built: a muted link with a Soon pill to /soon/<slug>. */
	soon?: boolean;
	/** For a Soon link: two or three plain sentences for its Coming soon page. */
	summary?: string;
	/** The label when its group folds into this one link ("Classes" alone reads as "Sunday school"). */
	aloneLabel?: string;
}

export interface NavGroup {
	label: string;
	/** The group's landing page, listing its links. */
	href: string;
	icon: IconName;
	blurb: string;
	links: NavLink[];
	/** Stays a group even with one real link, so its Soon links show (Reports and Custom reports). */
	keepGroup?: boolean;
	/** Set by visibleNav on a group made only of Soon links: its heading shows the Soon pill too. */
	soon?: boolean;
}

/** A planned feature's link: muted, with a Soon pill, to its Coming soon page. */
function soon(slug: string, label: string, icon: IconName, any: Permission[], blurb: string, summary: string): NavLink {
	return { href: `/soon/${slug}`, label, icon, any, blurb, summary, soon: true };
}

/** Slugs of Soon items that have shipped: /soon/<slug> redirects to the real page. */
export const SHIPPED: Record<string, string> = { attendance: '/attendance', 'custom-reports': '/reports/custom' };

export type NavEntry = NavLink | NavGroup;
export const isGroup = (e: NavEntry): e is NavGroup => 'links' in e;

/** The menu. Groups fold; a group with one visible link becomes that link. */
export const NAV_TREE: NavEntry[] = [
	{ href: '/', label: 'Dashboard', icon: 'home', any: [], blurb: 'What needs doing today' },
	{
		label: 'People',
		href: '/people',
		icon: 'people',
		blurb: 'Members, visitors and households',
		links: [
			{ href: '/members', label: 'Members', icon: 'userCheck', any: ['people.view', 'people.class', 'people.names'], blurb: 'The church roll and everyone on it' },
			{ href: '/visitors', label: 'Visitors', icon: 'userPlus', any: ['people.view', 'people.class'], blurb: 'Visitors, prospects and attenders, with follow-up', count: 'visitors', countText: 'need a visit' },
			{ href: '/households', label: 'Households', icon: 'home', any: ['people.view'], blurb: 'Families and the people who live together' },
			{ href: '/directory', label: 'Directory', icon: 'bookUser', any: ['people.view', 'people.class'], blurb: 'The pictorial directory, on screen and in print' },
			{ href: '/groups', label: 'Groups', icon: 'usersRound', any: ['groups.view', 'groups.edit'], blurb: 'Ministries, committees and teams' },
			soon('serving', 'Serving schedule', 'calendar', ['people.view', 'groups.view'], 'Who serves each week, with reminders', 'Who is serving in the nursery, as ushers, in music and on the sound board each week, with reminders sent ahead.'),
			soon('prayer', 'Prayer list', 'heart', ['people.view'], 'Requests, answers, and who has been prayed for', 'The church prayer list: requests, answers, and who has been prayed for. Members see the list through the member portal.'),
			soon('portal', 'Member portal', 'idCard', ['admin.settings'], 'Members update their own address and phone', 'Members sign in on the church website (through Tentmaker) to see the directory, update their own address and phone, and see their giving.')
		]
	},
	{
		label: 'Sunday school',
		href: '/sunday-school',
		icon: 'book',
		blurb: 'Classes, the weekly report and promotion',
		links: [
			{ href: '/sunday-school', label: 'Classes', aloneLabel: 'Sunday school', icon: 'book', any: ['ss.view'], blurb: 'Departments and classes, and who is not in a class' },
			{ href: '/sunday-school/my-class', label: 'My class', icon: 'userCheck', any: ['ss.class'], blurb: 'Take the roll and send the class report' },
			{ href: '/sunday-school/sunday', label: 'Sunday report', icon: 'list', any: ['ss.edit'], blurb: 'Which classes have reported, and enter any class' },
			{ href: '/sunday-school/promotion', label: 'Promotion', icon: 'graduation', any: ['ss.edit'], blurb: 'Next year’s classes on promotion Sunday' }
		]
	},
	{
		label: 'Church book',
		href: '/church-book',
		icon: 'book',
		blurb: 'The roll and spiritual records',
		links: [
			{ href: '/roll', label: 'Church roll', icon: 'list', any: ['people.view'], blurb: 'Who is on the roll on any date' },
			{ href: '/spiritual', label: 'Spiritual records', icon: 'water', any: ['spiritual.view'], blurb: 'Salvations and baptisms, and members whose baptism is not recorded', count: 'spiritual', countText: 'baptism not recorded' }
		]
	},
	{
		label: 'Services and events',
		href: '/services',
		icon: 'calendar',
		blurb: 'Attendance, the church calendar and check-in',
		links: [
			{ href: '/attendance', label: 'Record a count', icon: 'people', any: ['attendance.record'], blurb: 'The head count for a service, from the back of the room' },
			{ href: '/attendance/report', label: 'Attendance report', icon: 'chart', any: ['attendance.view'], blurb: 'Each service by week, with averages and last year' },
			soon('events', 'Events', 'calendar', ['people.view'], 'The church calendar', 'A church calendar of services, revival meetings, fellowships and special days. Events can publish to the church website through Tentmaker.'),
			soon('check-in', 'Check-in', 'tag', ['people.view'], 'Children into nursery and classes, with name tags', 'Check children into nursery and classes with a printed name tag and a matching pickup tag for the parent.')
		]
	},
	{
		label: 'Visitation',
		href: '/visitation',
		icon: 'walk',
		blurb: 'Visits, follow-up and visitation night',
		links: [
			{ href: '/visits/mine', label: 'My visits', icon: 'walk', any: ['visitation.log'], blurb: 'Your stops and your team’s, on your phone' },
			{ href: '/visitation/follow-up', label: 'Follow-up', icon: 'list', any: ['people.view'], blurb: 'Your follow-ups, overdue visits and visitors not contacted', count: 'followUp', countText: 'overdue' },
			{ href: '/visitors/sheet', label: 'Night sheet', icon: 'doc', any: ['visitation.log'], blurb: 'A printable list for one team or one area' },
			{ href: '/visitation/links', label: 'Send visit link', icon: 'mail', any: ['visitation.log'], blurb: 'Stops for a worker without an account, on their own phone' },
			{ href: '/visitation/reports', label: 'Visit reports', icon: 'userCheck', any: ['visitation.log'], blurb: 'Reports sent from visit links, waiting for approval', count: 'reports', countText: 'waiting for review' },
			soon('bus', 'Bus ministry', 'pin', ['people.view', 'visitation.log'], 'Bus routes, riders and Saturday visiting', 'Bus routes, riders and Saturday visiting for each route, with each Sunday’s rider count.'),
			soon('plan', 'Plan a visitation night', 'list', ['people.view'], 'Split the people to visit among the teams', 'Pick the people who have not been visited in a while, grouped by area, and split them among the teams going out that night.')
		]
	},
	{
		label: 'Giving',
		href: '/giving',
		icon: 'gift',
		blurb: 'Giving units, offerings, statements and funds',
		links: [
			{ href: '/giving', label: 'Giving units', icon: 'home', any: ['giving.view'], blurb: 'Households and givers, with envelope numbers and totals' },
			{ href: '/giving/offerings', label: 'Offerings', icon: 'layers', any: ['giving.batch', 'giving.entry', 'giving.view'], blurb: 'Counting each service’s offering', count: 'offerings', countText: 'open more than two days' },
			{ href: '/giving/offerings/direct', label: 'Gifts outside offerings', icon: 'mail', any: ['giving.view', 'giving.entry'], blurb: 'Single gifts, for matching to bank deposits', count: 'gifts', countText: 'not yet in a deposit' },
			{ href: '/giving/statements', label: 'Statements', icon: 'doc', any: ['giving.view'], blurb: 'Year-end and one-giver contribution statements' },
			{ href: '/giving/faith-promise', label: 'Faith promise', icon: 'heart', any: ['giving.view'], blurb: 'Missions commitments and progress' },
			{ href: '/giving/funds', label: 'Funds', icon: 'piggyBank', any: ['giving.view'], blurb: 'Where gifts go, and which are deductible' },
			{ href: '/giving/deposits', label: 'Deposits', icon: 'landmark', any: ['giving.batch', 'giving.entry', 'giving.view'], blurb: 'Counted money grouped for the bank, and what is not yet deposited' },
			soon('missionaries', 'Missionaries', 'heart', ['giving.view'], 'Missionaries the church supports', 'The missionaries the church supports: monthly support amounts, field, furlough dates and prayer letters, tied to faith promise.')
		]
	},
	{
		label: 'Reports',
		href: '/reports',
		icon: 'chart',
		blurb: 'Birthdays, the clerk’s report, giving by fund',
		keepGroup: true,
		links: [
			{ href: '/reports', label: 'Reports', icon: 'chart', any: ['people.view', 'giving.view'], blurb: 'Birthdays, the clerk’s report, giving by fund' },
			{ href: '/reports/custom', label: 'Custom reports', icon: 'list', any: ['people.view', 'giving.view', 'attendance.view'], blurb: 'Build your own report, save it, and share it with a role' }
		]
	},
	{
		label: 'Messages',
		href: '/messages',
		icon: 'mail',
		blurb: 'Email and text to the church',
		links: [
			soon('messages', 'Email and text', 'mail', ['people.view'], 'Email or text a group, a class or the church', 'Send an email or text to a group, a class, a saved list or the whole church, with replies kept on each person’s record.')
		]
	},
	{
		label: 'Settings',
		href: '/settings',
		icon: 'gear',
		blurb: 'Your account and the church’s settings',
		links: [
			{ href: '/settings/account', label: 'My account', icon: 'person', any: [], blurb: 'Colors, large print, two-factor and your data' },
			{ href: '/settings/go-live', label: 'Go live', icon: 'check', any: ['admin.settings'], blurb: 'Whether this install is ready for real records, and removing the demo church', count: 'goLive', countText: 'readiness items to look at' },
			{ href: '/settings/church', label: 'Church details', icon: 'home', any: ['admin.settings', 'giving.edit'], blurb: 'Name, address, visitation, sign-in policy and email' },
			{ href: '/settings/users', label: 'Users', icon: 'idCard', any: ['admin.users'], blurb: 'Who can sign in, and their roles', count: 'users', countText: 'must set up two-factor' },
			{ href: '/settings/passes', label: 'Passes', icon: 'key', any: ['admin.users'], blurb: 'Phones set up for ushers and teachers, without a sign-in' },
			{ href: '/settings/roles', label: 'Roles and permissions', icon: 'key', any: ['admin.users'], blurb: 'What each role may see and change' },
			{ href: '/settings/tags', label: 'Tags', icon: 'tag', any: ['people.view'], blurb: 'Every tag with its count; rename and merge' },
			{ href: '/settings/fields', label: 'Custom fields', icon: 'list', any: ['admin.settings'], blurb: 'Extra fields on people' },
			{ href: '/settings/import', label: 'Import', icon: 'upload', any: ['people.edit', 'giving.edit'], blurb: 'Bring in people and giving from a spreadsheet or Servant Keeper' },
			{ href: '/settings/letters', label: 'Letters', icon: 'doc', any: ['letters.manage', 'admin.settings'], blurb: 'Letter templates for visitors, members and invitations, printed on the letterhead' },
			{ href: '/settings/email', label: 'Email', icon: 'mail', any: ['admin.settings'], blurb: 'The emails MannaScript sends, and sent mail' },
			{ href: '/settings/backups', label: 'Backups', icon: 'database', any: ['admin.settings'], blurb: 'Nightly backups and restore', count: 'backups', countText: 'off-site copy needs attention' },
			{ href: '/settings/storage', label: 'Storage', icon: 'layers', any: ['admin.settings'], blurb: 'Space used by the database, documents, photos and backups, and what R2 would cost', count: 'storage', countText: 'storage warnings' },
			{ href: '/settings/audit', label: 'Audit history', icon: 'scroll', any: ['audit.view'], blurb: 'Every change, sign-in and export' }
		]
	}
];

const allowed = (perms: string[], any: Permission[]) => any.length === 0 || any.some((p) => perms.includes(p));

export interface NavOptions {
	/** The church setting "Show coming soon features in the menu" (on by default). */
	soon?: boolean;
}

/**
 * One group for one user: its real links, then its Soon links (when shown), or null when it shows nothing.
 * Soon links never make an otherwise empty group visible, unless every link in the group is Soon.
 */
function groupFor(e: NavGroup, perms: string[], opts: NavOptions): NavGroup | null {
	const showSoon = opts.soon ?? true;
	const real = e.links.filter((l) => !l.soon && allowed(perms, l.any));
	const later = showSoon ? e.links.filter((l) => l.soon && allowed(perms, l.any)) : [];
	if (e.links.every((l) => l.soon)) return later.length ? { ...e, links: later, soon: true } : null;
	if (!real.length) return null;
	return { ...e, links: [...real, ...later] };
}

/**
 * The menu for one user: hidden links dropped, empty groups dropped, and a group with one real link
 * becomes that link (Soon links do not count, so they are dropped with it; Reports keeps its group).
 */
export function visibleNav(perms: string[], opts: NavOptions = {}): NavEntry[] {
	const out: NavEntry[] = [];
	for (const e of NAV_TREE) {
		if (!isGroup(e)) {
			if (allowed(perms, e.any)) out.push(e);
			continue;
		}
		const g = groupFor(e, perms, opts);
		if (!g) continue;
		const real = g.links.filter((l) => !l.soon);
		if (real.length === 1 && (!e.keepGroup || real.length === g.links.length)) out.push(real[0].aloneLabel ? { ...real[0], label: real[0].aloneLabel } : real[0]);
		else out.push(g);
	}
	return out;
}

/** The group a landing page lists, for one user (null when they may see none of it). Soon links come last. */
export function visibleGroup(perms: string[], href: string, opts: NavOptions = {}): NavGroup | null {
	const g = NAV_TREE.find((e): e is NavGroup => isGroup(e) && e.href === href);
	return g ? groupFor(g, perms, opts) : null;
}

/** A Soon item this user may see, by slug (null when unknown, not theirs, or the church hides Soon items). */
export function soonItem(perms: string[], slug: string, opts: NavOptions = {}): NavLink | null {
	if (!(opts.soon ?? true)) return null;
	for (const e of NAV_TREE) for (const l of isGroup(e) ? e.links : [e]) if (l.soon && l.href === `/soon/${slug}` && allowed(perms, l.any)) return l;
	return null;
}

/** The current link: the longest visible href that the path starts with (so the sidebar and page tabs agree). */
export function currentHref(entries: NavEntry[], path: string): string | null {
	const hrefs = entries.flatMap((e) => (isGroup(e) ? [e.href, ...e.links.map((l) => l.href)] : [e.href]));
	let best: string | null = null;
	for (const h of hrefs) {
		const hit = h === '/' ? path === '/' : path === h || path.startsWith(h + '/');
		if (hit && (!best || h.length > best.length)) best = h;
	}
	return best;
}
