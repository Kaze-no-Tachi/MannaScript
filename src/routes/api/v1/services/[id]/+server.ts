import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { updateService } from '#lib/server/services/attendance';

/** Rename, change the day or time, turn on or off, or move up or down ({ move: 'up' | 'down' }). */
export const PATCH = api(async ({ locals, params, request }) => json(await updateService(locals.actor, params.id!, await request.json())));
