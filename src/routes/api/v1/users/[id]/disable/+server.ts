import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { setUserActive } from '#lib/server/services/users';

export const POST = api(async ({ locals, params }) => json(await setUserActive(locals.actor, params.id!, false)));
