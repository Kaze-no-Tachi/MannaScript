import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { addMember } from '$lib/server/services/groups';

export const POST = api(async ({ locals, params, request }) => json(await addMember(locals.actor, params.id!, await request.json()), { status: 201 }));
