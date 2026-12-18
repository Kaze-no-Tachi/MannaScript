import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { addPasskey, listPasskeys } from '$lib/server/passkeys';

export const GET = api(async ({ locals }) => json(await listPasskeys(locals.actor)));
/** { name, response } from the browser after registration options. */
export const POST = api(async ({ locals, request }) => json(await addPasskey(locals.actor, await request.json()), { status: 201 }));
