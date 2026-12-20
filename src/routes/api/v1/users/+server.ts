import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createUser, listUsers } from '#lib/server/services/users';

// Bodies are validated inside the services, after the permission check.
export const GET = api(async ({ locals }) => json(await listUsers(locals.actor)));
export const POST = api(async ({ locals, request }) => json(await createUser(locals.actor, await request.json()), { status: 201 }));
