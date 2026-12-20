import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createVisit } from '#lib/server/services/visits';

export const POST = api(async ({ locals, request }) => json(await createVisit(locals.actor, await request.json()), { status: 201 }));
