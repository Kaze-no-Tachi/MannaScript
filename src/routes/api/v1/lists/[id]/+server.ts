import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { deleteSavedList, getSavedList } from '#lib/server/services/reports';
import { listPeople } from '#lib/server/services/people';

export const GET = api(async ({ locals, params }) => {
	const list = await getSavedList(locals.actor, params.id!);
	return json({ list, people: await listPeople(locals.actor, list.filters) });
});
export const DELETE = api(async ({ locals, params }) => json(await deleteSavedList(locals.actor, params.id!)));
