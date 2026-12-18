import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { followUpSummary } from '$lib/server/services/visits';

export const GET = api(async ({ locals }) => json(await followUpSummary(locals.actor)));
