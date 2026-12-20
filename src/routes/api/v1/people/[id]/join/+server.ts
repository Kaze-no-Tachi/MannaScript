import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { joinPerson } from '#lib/server/services/addPerson';

/** Receives an existing person into membership (and records the baptism when by experience and baptism). */
export const POST = api(async ({ locals, params, request }) => json(await joinPerson(locals.actor, params.id!, await request.json()), { status: 201 }));
