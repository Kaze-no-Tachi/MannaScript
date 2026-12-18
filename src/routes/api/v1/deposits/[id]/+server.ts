import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { deleteDeposit, getDeposit } from '$lib/server/services/deposits';

export const GET = api(async ({ locals, params }) => json(await getDeposit(locals.actor, params.id!)));
export const DELETE = api(async ({ locals, params }) => json(await deleteDeposit(locals.actor, params.id!)));
