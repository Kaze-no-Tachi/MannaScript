import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { visitationSheet } from '$lib/server/services/visits';

export const GET = api(async ({ locals, url }) => json(await visitationSheet(locals.actor, Object.fromEntries(url.searchParams))));
