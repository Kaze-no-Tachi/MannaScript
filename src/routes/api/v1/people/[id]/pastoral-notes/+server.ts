import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { createPastoralNote, listPastoralNotes } from '$lib/server/services/churchbook';

export const GET = api(async ({ locals, params }) => json(await listPastoralNotes(locals.actor, params.id!)));
export const POST = api(async ({ locals, params, request }) => json(await createPastoralNote(locals.actor, params.id!, await request.json()), { status: 201 }));
