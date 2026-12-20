import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { requirePersonVisible } from '#lib/server/actor';
import { personGroups } from '#lib/server/services/groups';

export const GET = api(async ({ locals, params }) => {
	await requirePersonVisible(locals.actor, params.id!);
	return json(await personGroups(locals.actor, [params.id!]));
});
