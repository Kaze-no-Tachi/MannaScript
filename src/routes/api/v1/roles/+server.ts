import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createCustomRole, listRoles } from '#lib/server/services/roles';

export const GET = api(async ({ locals }) => json(await listRoles(locals.actor)));
export const POST = api(async ({ locals, request }) => json(await createCustomRole(locals.actor, await request.json()), { status: 201 }));
