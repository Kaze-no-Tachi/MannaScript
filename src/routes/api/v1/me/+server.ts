import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { requireSignedIn } from '$lib/server/actor';

export const GET = api(async ({ locals }) => {
	const a = requireSignedIn(locals.actor);
	return json({
		id: a.userId,
		name: a.name,
		email: a.email,
		roles: a.roleKeys,
		permissions: [...a.perms].sort(),
		twoFactorEnabled: a.twoFactorEnabled,
		idleMinutes: a.idleMinutes,
		largeType: a.largeType
	});
});
