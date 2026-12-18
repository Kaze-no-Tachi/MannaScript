import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { addEntry } from '$lib/server/services/batches';

export const POST = api(async ({ locals, params, request }) => json(await addEntry(locals.actor, params.id!, await request.json()), { status: 201 }));
