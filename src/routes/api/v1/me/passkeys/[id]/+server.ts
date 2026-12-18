import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { removePasskeys, renamePasskey } from '$lib/server/passkeys';

export const PATCH = api(async ({ locals, params, request }) => json(await renamePasskey(locals.actor, params.id!, await request.json())));
export const DELETE = api(async ({ locals, params }) => json(await removePasskeys(locals.actor, { id: params.id! })));
