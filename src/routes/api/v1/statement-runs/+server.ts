import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createRun, listRuns } from '#lib/server/services/statements';

export const GET = api(async ({ locals }) => json(await listRuns(locals.actor)));
export const POST = api(async ({ locals, request }) => json(await createRun(locals.actor, await request.json()), { status: 201 }));
