import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { requireAny } from '$lib/server/actor';
import { roleLabels, updateRoleLabels } from '$lib/server/services/groups';

/** What the church calls group roles (leader, assistant, member). */
export const GET = api(async ({ locals }) => {
	requireAny(locals.actor, 'groups.view', 'groups.edit', 'ss.view', 'ss.edit', 'ss.class');
	return json(await roleLabels());
});
export const PATCH = api(async ({ locals, request }) => json(await updateRoleLabels(locals.actor, await request.json())));
