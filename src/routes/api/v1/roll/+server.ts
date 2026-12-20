import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { churchRoll } from '#lib/server/services/reports';

export const GET = api(async ({ locals, url }) => json(await churchRoll(locals.actor, url.searchParams.get('date') ?? undefined)));
