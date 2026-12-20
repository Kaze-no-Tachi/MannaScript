import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { undeposited } from '#lib/server/services/deposits';

/** Counted money not yet in any deposit. */
export const GET = api(async ({ locals }) => json(await undeposited(locals.actor)));
