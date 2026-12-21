import { listRoles } from '#lib/server/services/roles';
import { getUserDetail } from '#lib/server/userAdmin';
import type { PageServerLoad } from './$types';

/** One user: admin.users, or the user themselves (Account, Sign-in and security, Sessions, Connected apps). */
export const load: PageServerLoad = async ({ locals, params }) => {
	const detail = await getUserDetail(locals.actor, params.id);
	return {
		...detail,
		allRoles: detail.full ? (await listRoles(locals.actor)).map((r) => ({ key: r.key, name: r.name, giving: r.permissions.some((p) => p.startsWith('giving.')) })) : []
	};
};
