import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { createHousehold, listHouseholds } from '$lib/server/services/households';

export const GET = api(async ({ locals, url }) => json(await listHouseholds(locals.actor, { q: url.searchParams.get('q') ?? undefined })));
export const POST = api(async ({ locals, request }) => json(await createHousehold(locals.actor, await request.json()), { status: 201 }));
