import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { removeDemo } from '#lib/server/services/goLive';

/** Removes the demo data: { confirm: the church's short name }. Backs up first. */
export const POST = api(async ({ locals, request }) => json(await removeDemo(locals.actor, await request.json())));
