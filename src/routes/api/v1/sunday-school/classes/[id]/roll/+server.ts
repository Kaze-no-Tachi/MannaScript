import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { classRoll } from '#lib/server/services/sundaySchool';
import { today } from '#lib/server/services/common';

/** The class roll for a date (default today): students, visitors marked present, the report, who is missing. */
export const GET = api(async ({ locals, params, url }) => json(await classRoll(locals.actor, params.id!, url.searchParams.get('date') || today())));
