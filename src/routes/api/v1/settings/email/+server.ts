import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { getEmailSettings, updateEmailSettings } from '#lib/server/services/settings';

export const GET = api(async ({ locals }) => json(await getEmailSettings(locals.actor)));
export const PATCH = api(async ({ locals, request }) => json(await updateEmailSettings(locals.actor, await request.json())));
