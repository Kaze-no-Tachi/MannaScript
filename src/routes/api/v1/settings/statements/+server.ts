import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { getStatementSettings, updateStatementSettings } from '$lib/server/services/statements';

export const GET = api(async ({ locals }) => json(await getStatementSettings(locals.actor)));
export const PATCH = api(async ({ locals, request }) => json(await updateStatementSettings(locals.actor, await request.json())));
