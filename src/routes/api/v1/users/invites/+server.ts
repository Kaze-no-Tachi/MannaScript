import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { inviteStatuses } from '#lib/server/services/users';

/** Invites by user: pending, used or expired, for users who have never signed in (admin.users). */
export const GET = api(async ({ locals }) => json(Object.fromEntries(await inviteStatuses(locals.actor))));
