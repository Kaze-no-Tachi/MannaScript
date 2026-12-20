import { canAny } from '$lib/server/actor';
import { listRoles } from '$lib/server/services/roles';
import { listUsers } from '$lib/server/services/users';
import { visitationWorkers } from '$lib/server/services/visits';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const showDeleted = url.searchParams.get('deleted') === '1';
	return {
		showDeleted,
		me: locals.actor?.userId ?? null,
		users: await listUsers(locals.actor, { deleted: showDeleted }),
		roles: (await listRoles(locals.actor)).map((r) => ({ key: r.key, name: r.name, giving: r.permissions.some((p) => p.startsWith('giving.')) })),
		// Who can take over open follow-ups when a user is deleted.
		workers: canAny(locals.actor, 'visitation.log', 'people.view') ? await visitationWorkers(locals.actor) : []
	};
};
