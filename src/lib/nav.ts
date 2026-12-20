import type { Permission } from './permissions';
import type { IconName } from './icons';

export type CountKey = 'visitors' | 'followUp' | 'spiritual' | 'offerings' | 'gifts' | 'users' | 'backups' | 'reports';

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
}

export interface NavGroup {
	label: string;
	/** The group's landing page, listing its links. */
	href: string;
	icon: IconName;
	blurb: string;
	links: NavLink[];
}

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
			{ href: '/groups', label: 'Groups', icon: 'usersRound', any: ['groups.view', 'ss.view', 'ss.class'], blurb: 'Classes, ministries, committees and teams' }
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
		label: 'Visitation',
		href: '/visitation',
		icon: 'walk',
		blurb: 'Visits, follow-up and visitation night',
		links: [
			{ href: '/visits/mine', label: 'My visits', icon: 'walk', any: ['visitation.log'], blurb: 'Your stops and your team’s, on your phone' },
			{ href: '/visitation/follow-up', label: 'Follow-up', icon: 'list', any: ['people.view'], blurb: 'Your follow-ups, overdue visits and visitors not contacted', count: 'followUp', countText: 'overdue' },
			{ href: '/visitors/sheet', label: 'Night sheet', icon: 'doc', any: ['visitation.log'], blurb: 'A printable list for one team or one area' },
			{ href: '/visitation/links', label: 'Send visit link', icon: 'mail', any: ['visitation.log'], blurb: 'Stops for a worker without an account, on their own phone' },
			{ href: '/visitation/reports', label: 'Visit reports', icon: 'userCheck', any: ['visitation.log'], blurb: 'Reports sent from visit links, waiting for approval', count: 'reports', countText: 'waiting for review' }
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
			{ href: '/giving/deposits', label: 'Deposits', icon: 'landmark', any: ['giving.batch', 'giving.entry', 'giving.view'], blurb: 'Counted money grouped for the bank, and what is not yet deposited' }
		]
	},
	{ href: '/reports', label: 'Reports', icon: 'chart', any: ['people.view', 'giving.view'], blurb: 'Birthdays, the clerk’s report, giving by fund' },
	{
		label: 'Settings',
		href: '/settings',
		icon: 'gear',
		blurb: 'Your account and the church’s settings',
		links: [
			{ href: '/settings/account', label: 'My account', icon: 'person', any: [], blurb: 'Colors, large print, two-factor and your data' },
			{ href: '/settings/church', label: 'Church details', icon: 'home', any: ['admin.settings', 'giving.edit'], blurb: 'Name, address, visitation, sign-in policy and email' },
			{ href: '/settings/users', label: 'Users', icon: 'idCard', any: ['admin.users'], blurb: 'Who can sign in, and their roles', count: 'users', countText: 'must set up two-factor' },
			{ href: '/settings/roles', label: 'Roles and permissions', icon: 'key', any: ['admin.users'], blurb: 'What each role may see and change' },
			{ href: '/settings/tags', label: 'Tags', icon: 'tag', any: ['people.view'], blurb: 'Every tag with its count; rename and merge' },
			{ href: '/settings/fields', label: 'Custom fields', icon: 'list', any: ['admin.settings'], blurb: 'Extra fields on people' },
			{ href: '/settings/import', label: 'Import', icon: 'upload', any: ['people.edit', 'giving.edit'], blurb: 'Bring in people and giving from a spreadsheet or Servant Keeper' },
			{ href: '/settings/backups', label: 'Backups', icon: 'database', any: ['admin.settings'], blurb: 'Nightly backups and restore', count: 'backups', countText: 'off-site copy needs attention' },
			{ href: '/settings/audit', label: 'Audit history', icon: 'scroll', any: ['audit.view'], blurb: 'Every change, sign-in and export' }
		]
	}
];

const allowed = (perms: string[], any: Permission[]) => any.length === 0 || any.some((p) => perms.includes(p));

/** The menu for one user: hidden links dropped, empty groups dropped, one-link groups become that link. */
export function visibleNav(perms: string[]): NavEntry[] {
	const out: NavEntry[] = [];
	for (const e of NAV_TREE) {
		if (!isGroup(e)) {
			if (allowed(perms, e.any)) out.push(e);
			continue;
		}
		const links = e.links.filter((l) => allowed(perms, l.any));
		if (links.length === 1) out.push(links[0]);
		else if (links.length > 1) out.push({ ...e, links });
	}
	return out;
}

/** The group a landing page lists, for one user (null when they may see none of it). */
export function visibleGroup(perms: string[], href: string): NavGroup | null {
	const g = NAV_TREE.find((e): e is NavGroup => isGroup(e) && e.href === href);
	if (!g) return null;
	const links = g.links.filter((l) => allowed(perms, l.any));
	return links.length ? { ...g, links } : null;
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
