import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { assignAbsentee } from '#lib/server/services/sundaySchool';

/** Assign a visit to a student who has been missing (the normal follow-up). */
export const POST = api(async ({ locals, params, request }) => json(await assignAbsentee(locals.actor, params.id!, await request.json())));
