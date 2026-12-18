import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { recordNoncash } from '$lib/server/services/giving';

export const POST = api(async ({ locals, params, request }) => json(await recordNoncash(locals.actor, params.id!, await request.json()), { status: 201 }));
