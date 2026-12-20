import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createResetLink } from '#lib/server/services/users';

export const POST = api(async ({ locals, params }) => json(await createResetLink(locals.actor, params.id!), { status: 201 }));
