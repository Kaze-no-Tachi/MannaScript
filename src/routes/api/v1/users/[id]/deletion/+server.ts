import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { deletionCheck } from '#lib/server/services/users';

/** What deleting this user would do, for the confirmation: remove outright or keep the name, and open follow-ups. */
export const GET = api(async ({ locals, params }) => json(await deletionCheck(locals.actor, params.id!)));
