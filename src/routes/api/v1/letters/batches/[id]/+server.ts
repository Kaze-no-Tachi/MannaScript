import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { batchSummary } from '#lib/server/services/letters';

export const GET = api(async ({ locals, params }) => json(await batchSummary(locals.actor, params.id!)));
