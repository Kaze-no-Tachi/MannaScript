import { can } from '#lib/server/actor';
import { listRoles } from '#lib/server/services/roles';
import { listUsersForPage } from '#lib/server/userAdmin';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const showDeleted = url.searchParams.get('deleted') === '1';
	const list = await listUsersForPage(locals.actor, { deleted: showDeleted });
	return {
		showDeleted,
		me: locals.actor?.userId ?? null,
		...list,
		canSettings: can(locals.actor, 'admin.settings'),
		roles: (await listRoles(locals.actor)).map((r) => ({ key: r.key, name: r.name, giving: r.permissions.some((p) => p.startsWith('giving.')) }))
	};
};
