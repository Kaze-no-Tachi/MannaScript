import { listRoles } from '$lib/server/services/roles';
import { listUsers } from '$lib/server/services/users';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	users: await listUsers(locals.actor),
	roles: (await listRoles(locals.actor)).map((r) => ({ key: r.key, name: r.name, giving: r.permissions.some((p) => p.startsWith('giving.')) }))
});
