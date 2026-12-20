import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { revokePassDevice } from '#lib/server/pass';

/** Revoke one device: it stops working on its next request. Needs admin.users. */
export const DELETE = api(async ({ locals, params }) => json(await revokePassDevice(locals.actor, params.id!)));
