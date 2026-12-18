import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { createEvent, listEvents } from '$lib/server/services/churchbook';

export const GET = api(async ({ locals, params }) => json(await listEvents(locals.actor, params.id!)));
export const POST = api(async ({ locals, params, request }) => json(await createEvent(locals.actor, params.id!, await request.json()), { status: 201 }));
