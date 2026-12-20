import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { getStatement } from '#lib/server/services/statements';

export const GET = api(async ({ locals, params }) => json(await getStatement(locals.actor, params.id!)));
