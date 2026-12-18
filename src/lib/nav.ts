import type { Permission } from './permissions';

export interface NavItem {
	href: string;
	label: string;
	any: Permission[];
}

/** Sidebar entries. Each shows only for users holding one of `any`. The server checks again on every request. */
export const NAV: NavItem[] = [
	{ href: '/', label: 'Dashboard', any: [] },
	{ href: '/members', label: 'Members', any: ['people.view', 'people.class', 'people.names'] },
	{ href: '/households', label: 'Households', any: ['people.view'] },
	{ href: '/roll', label: 'Church roll', any: ['people.view'] },
	{ href: '/spiritual', label: 'Spiritual records', any: ['spiritual.view'] },
	{ href: '/directory', label: 'Directory', any: ['people.view', 'people.class'] },
	{ href: '/batches', label: 'Batches', any: ['giving.batch', 'giving.entry', 'giving.view'] },
	{ href: '/giving', label: 'Giving', any: ['giving.view'] },
	{ href: '/funds', label: 'Funds', any: ['giving.view'] },
	{ href: '/reports', label: 'Reports', any: ['people.view', 'giving.view'] },
	{ href: '/import', label: 'Import', any: ['people.edit', 'giving.edit'] },
	{ href: '/admin', label: 'Administration', any: ['admin.users', 'admin.settings', 'audit.view'] },
	{ href: '/settings', label: 'Settings', any: [] }
];

export function visibleNav(perms: string[]) {
	return NAV.filter((n) => n.any.length === 0 || n.any.some((p) => perms.includes(p)));
}
