import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { unitStatements } from '$lib/server/services/statements';

export const GET = api(async ({ locals, params }) => json(await unitStatements(locals.actor, params.id!)));
