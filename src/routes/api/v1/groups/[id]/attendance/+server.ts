import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { getAttendance, saveAttendance } from '#lib/server/services/groups';

export const GET = api(async ({ locals, params, url }) => json(await getAttendance(locals.actor, params.id!, url.searchParams.get('date') ?? new Date().toISOString().slice(0, 10))));
export const PUT = api(async ({ locals, params, request }) => json(await saveAttendance(locals.actor, params.id!, await request.json())));
