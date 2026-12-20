import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { markDeposited } from '#lib/server/services/deposits';

export const POST = api(async ({ locals, params, request }) => json(await markDeposited(locals.actor, params.id!, await request.json())));
