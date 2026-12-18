import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { updateMember } from '$lib/server/services/groups';

/** Change a member's role, or end their membership with { leftOn }. Membership rows are never deleted. */
export const PATCH = api(async ({ locals, params, request }) => json(await updateMember(locals.actor, params.id!, await request.json())));
