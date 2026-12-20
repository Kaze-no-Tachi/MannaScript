import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { sundaySchoolReport } from '#lib/server/services/sundaySchool';

/** The Sunday school report for one Sunday (?date=, default the latest reported). */
export const GET = api(async ({ locals, url }) => json(await sundaySchoolReport(locals.actor, url.searchParams.get('date'))));
