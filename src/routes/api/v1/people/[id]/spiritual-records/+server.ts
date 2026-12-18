import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { createSpiritual, listSpiritualForPerson } from '$lib/server/services/churchbook';

export const GET = api(async ({ locals, params }) => json(await listSpiritualForPerson(locals.actor, params.id!)));
export const POST = api(async ({ locals, params, request }) => json(await createSpiritual(locals.actor, params.id!, await request.json()), { status: 201 }));
