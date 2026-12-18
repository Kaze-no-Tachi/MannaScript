import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { authenticationOptions } from '$lib/server/passkeys';

/** Sign in with a passkey, step 1 (no sign-in needed). */
export const POST = api(async (event) => json(await authenticationOptions(event)));
