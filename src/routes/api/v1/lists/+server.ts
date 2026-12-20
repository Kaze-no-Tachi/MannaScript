import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createSavedList, listSavedLists } from '#lib/server/services/reports';

export const GET = api(async ({ locals }) => json(await listSavedLists(locals.actor)));
export const POST = api(async ({ locals, request }) => json(await createSavedList(locals.actor, await request.json()), { status: 201 }));
