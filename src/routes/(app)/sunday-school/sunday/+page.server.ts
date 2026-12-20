import { requireAny } from '#lib/server/actor';
import { sundaySchoolReport } from '#lib/server/services/sundaySchool';
import { today } from '#lib/server/services/common';
import { sundayOnOrBefore } from '#lib/sundaySchool';
import type { PageServerLoad } from './$types';

/** The superintendent's Sunday view: every class for one Sunday, reported or not. */
export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'ss.edit');
	const d = url.searchParams.get('date');
	const date = d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : sundayOnOrBefore(today());
	return { report: await sundaySchoolReport(a, date), today: today() };
};
