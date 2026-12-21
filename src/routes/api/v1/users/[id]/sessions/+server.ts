import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { signOutEverywhere } from '#lib/server/userAdmin';

/** Sign out everywhere: admin.users, or the user themselves (keeping the session they are using). Audited. */
export const DELETE = api(async ({ locals, params }) => json(await signOutEverywhere(locals.actor, params.id!)));
