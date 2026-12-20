import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { groupEmails } from '#lib/server/services/groups';

/** Email addresses of the group's current members and leaders, to copy into an email program. */
export const GET = api(async ({ locals, params }) => json(await groupEmails(locals.actor, params.id!)));
