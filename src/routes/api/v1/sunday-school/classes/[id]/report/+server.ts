import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { saveClassReport } from '#lib/server/services/sundaySchool';

/** Saves the class's report for one Sunday: who was there, Bibles, the class offering and a note. */
export const PUT = api(async ({ locals, params, request }) => json(await saveClassReport(locals.actor, params.id!, await request.json())));
