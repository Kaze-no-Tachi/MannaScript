import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { requireAny } from '#lib/server/actor';
import { listPasskeys, removePasskeys } from '#lib/server/passkeys';

export const GET = api(async ({ locals, params }) => json(await listPasskeys(requireAny(locals.actor, 'admin.users'), params.id!)));
/** An administrator removes every passkey of a user (a lost phone). */
export const DELETE = api(async ({ locals, params }) => json(await removePasskeys(requireAny(locals.actor, 'admin.users'), { userId: params.id! })));
