import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { findGivers } from '#lib/server/services/gifts';

export const GET = api(async ({ locals, url }) => json(await findGivers(locals.actor, url.searchParams.get('q') ?? '')));
