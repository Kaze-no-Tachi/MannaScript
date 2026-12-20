import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { renameTag } from '#lib/server/services/tags';

export const PATCH = api(async ({ locals, params, request }) => json(await renameTag(locals.actor, params.id!, await request.json())));
