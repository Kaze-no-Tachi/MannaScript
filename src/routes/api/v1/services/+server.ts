import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createService, listServices } from '#lib/server/services/attendance';

export const GET = api(async ({ locals }) => json(await listServices(locals.actor)));
export const POST = api(async ({ locals, request }) => json(await createService(locals.actor, await request.json()), { status: 201 }));
