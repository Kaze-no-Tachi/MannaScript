import { requireAny } from '#lib/server/actor';
import { sundaySchoolReport } from '#lib/server/services/sundaySchool';
import { today } from '#lib/server/services/common';
import type { PageServerLoad } from './$types';

/** The Sunday school report (the record board) for one Sunday. */
export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'ss.view');
	const d = url.searchParams.get('date');
	return { report: await sundaySchoolReport(a, d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null), today: today() };
};
