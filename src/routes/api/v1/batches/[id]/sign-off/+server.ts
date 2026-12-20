import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { signOff } from '#lib/server/services/batches';

/** Body: the second counter's { email, password, code? }. */
export const POST = api(async ({ locals, params, request }) => json(await signOff(locals.actor, params.id!, await request.json())));
