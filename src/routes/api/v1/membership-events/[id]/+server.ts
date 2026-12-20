import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { deleteEvent, updateEvent } from '#lib/server/services/churchbook';

export const PATCH = api(async ({ locals, params, request }) => json(await updateEvent(locals.actor, params.id!, await request.json())));
export const DELETE = api(async ({ locals, params }) => json(await deleteEvent(locals.actor, params.id!)));
