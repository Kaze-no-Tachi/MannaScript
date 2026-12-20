import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { faithPromiseReport } from '#lib/server/services/faithPromise';

export const GET = api(async ({ locals, url }) => json(await faithPromiseReport(locals.actor, Number(url.searchParams.get('year') ?? new Date().getFullYear()))));
