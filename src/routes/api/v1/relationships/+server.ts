import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { createRelationship } from '$lib/server/services/people';

export const POST = api(async ({ locals, request }) => json(await createRelationship(locals.actor, await request.json()), { status: 201 }));
