import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { getVisitationSettings, updateVisitationSettings } from '$lib/server/services/visits';

export const GET = api(async ({ locals }) => json(await getVisitationSettings(locals.actor)));
export const PATCH = api(async ({ locals, request }) => json(await updateVisitationSettings(locals.actor, await request.json())));
