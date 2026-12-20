import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createFund, listFunds } from '#lib/server/services/giving';

export const GET = api(async ({ locals }) => json(await listFunds(locals.actor)));
export const POST = api(async ({ locals, request }) => json(await createFund(locals.actor, await request.json()), { status: 201 }));
