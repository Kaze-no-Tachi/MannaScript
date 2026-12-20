import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { setGrade } from '#lib/server/services/sundaySchool';

/** Sets a person's school grade as of this school year: { personId, grade } (0 kindergarten, null clears). */
export const PUT = api(async ({ locals, request }) => json(await setGrade(locals.actor, await request.json())));
