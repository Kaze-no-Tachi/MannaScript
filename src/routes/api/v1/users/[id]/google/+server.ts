import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { requireAny } from '$lib/server/actor';
import { disconnectGoogle } from '$lib/server/google';

/** An administrator disconnects a user's Google sign-in. */
export const DELETE = api(async ({ locals, params }) => json(await disconnectGoogle(requireAny(locals.actor, 'admin.users'), params.id!)));
