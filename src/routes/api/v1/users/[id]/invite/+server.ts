import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { sendNewInvite } from '#lib/server/services/users';

/** "Send a new invite": a fresh password link, emailed as the invite (admin.users, audited). */
export const POST = api(async ({ locals, params }) => json(await sendNewInvite(locals.actor, params.id!), { status: 201 }));
