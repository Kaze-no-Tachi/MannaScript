import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { assignEnvelope } from '#lib/server/services/giving';

export const POST = api(async ({ locals, params, request }) => json(await assignEnvelope(locals.actor, params.id!, await request.json()), { status: 201 }));
