import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { signInWithPasskey } from '#lib/server/passkeys';

/** Sign in with a passkey, step 2: { response, next }. */
export const POST = api(async (event) => json(await signInWithPasskey(event, await event.request.json())));
