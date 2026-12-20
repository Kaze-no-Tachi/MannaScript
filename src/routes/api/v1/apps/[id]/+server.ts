import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { disconnect } from '#lib/server/mcp/tokens';

/** Disconnect an app: your own, or anyone's for admin.users. */
export const DELETE = api(async ({ locals, params }) => json(await disconnect(locals.actor, params.id!)));
