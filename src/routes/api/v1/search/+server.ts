import { error, json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { search } from '#lib/server/services/search';
import { searchLimited } from '#lib/server/searchLimit';

/**
 * GET /api/v1/search?q=...&limit=8: people and households for the search panel, with totals.
 * people.view, like the lists. A read, so not audited; limited per user like the other reads it stands in for.
 */
export const GET = api(async ({ locals, url }) => {
	if (locals.actor && searchLimited(locals.actor.userId)) error(429, 'Too many searches. Wait a moment.');
	return json(await search(locals.actor, url.searchParams.get('q') ?? '', Number(url.searchParams.get('limit') ?? 8) || 8));
});
