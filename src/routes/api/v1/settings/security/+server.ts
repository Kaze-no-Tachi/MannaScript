import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { getSecurity, updateSecurity } from '#lib/server/services/settings';

export const GET = api(async ({ locals }) => json(await getSecurity(locals.actor)));
export const PATCH = api(async ({ locals, request }) => json(await updateSecurity(locals.actor, await request.json())));
