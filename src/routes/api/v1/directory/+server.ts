import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { directory } from '#lib/server/services/reports';

export const GET = api(async ({ locals, url }) => json(await directory(locals.actor, { includeVisitors: url.searchParams.get('visitors') === '1' })));
