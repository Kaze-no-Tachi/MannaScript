import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { getGivingSettings, updateGivingSettings } from '#lib/server/services/batches';

export const GET = api(async ({ locals }) => json(await getGivingSettings(locals.actor)));
export const PATCH = api(async ({ locals, request }) => json(await updateGivingSettings(locals.actor, await request.json())));
