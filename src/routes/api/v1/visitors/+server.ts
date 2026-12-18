import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { listVisitors } from '$lib/server/services/visits';

/** Visitors, prospects and attenders with follow-up state. Query: status, q, filter, source, days. */
export const GET = api(async ({ locals, url }) => json(await listVisitors(locals.actor, Object.fromEntries(url.searchParams))));
