import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { setEnteringByHand } from '#lib/server/services/readiness';

/** "We're entering by hand" for the Import item: { byHand: boolean }. */
export const PUT = api(async ({ locals, request }) => json(await setEnteringByHand(locals.actor, await request.json())));
