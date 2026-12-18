import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { deletePastoralNote } from '$lib/server/services/churchbook';

export const DELETE = api(async ({ locals, params }) => json(await deletePastoralNote(locals.actor, params.id!)));
