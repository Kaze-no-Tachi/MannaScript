import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createPerson, listPeople } from '#lib/server/services/people';

export const GET = api(async ({ locals, url }) => json(await listPeople(locals.actor, Object.fromEntries(url.searchParams))));
export const POST = api(async ({ locals, request }) => json(await createPerson(locals.actor, await request.json()), { status: 201 }));
