import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { signOutSession } from '#lib/server/userAdmin';

/** Sign out one session: admin.users, or the user themselves. Audited. */
export const DELETE = api(async ({ locals, params }) => json(await signOutSession(locals.actor, params.id!, params.sid!)));
