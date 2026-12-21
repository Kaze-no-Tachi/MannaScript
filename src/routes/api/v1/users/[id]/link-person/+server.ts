import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { linkRealPerson } from '#lib/server/services/placeholders';

/** "Link to a real person": merges the user's account placeholder into the chosen person (admin.users, audited). */
export const POST = api(async ({ locals, params, request }) => json(await linkRealPerson(locals.actor, params.id!, await request.json())));
