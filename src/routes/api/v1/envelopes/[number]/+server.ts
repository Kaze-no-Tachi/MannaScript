import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { lookupEnvelope } from '#lib/server/services/giving';

export const GET = api(async ({ locals, params, url }) => json(await lookupEnvelope(locals.actor, params.number!, url.searchParams.get('date') ?? undefined)));
