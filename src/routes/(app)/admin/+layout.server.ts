import { can, requireAny } from '$lib/server/actor';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'admin.users', 'admin.settings', 'audit.view');
	return { adminCan: { users: can(a, 'admin.users'), settings: can(a, 'admin.settings'), audit: can(a, 'audit.view') } };
};
