import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { getRun } from '#lib/server/services/statements';

export const GET = api(async ({ locals, params }) => json(await getRun(locals.actor, params.id!)));
