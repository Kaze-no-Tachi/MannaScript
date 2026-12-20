import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { setDifferenceNote } from '#lib/server/services/deposits';

export const PATCH = api(async ({ locals, params, request }) => json(await setDifferenceNote(locals.actor, params.id!, await request.json())));
