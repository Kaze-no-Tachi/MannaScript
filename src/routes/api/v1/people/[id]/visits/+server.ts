import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { listVisits } from '#lib/server/services/visits';

export const GET = api(async ({ locals, params }) => json(await listVisits(locals.actor, params.id!)));
