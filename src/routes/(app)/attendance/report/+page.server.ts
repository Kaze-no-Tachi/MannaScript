import { requireAny } from '#lib/server/actor';
import { attendanceReport } from '#lib/server/services/attendance';
import type { PageServerLoad } from './$types';

/** The attendance report (attendance.view): each service by week, averages, high and low, last year. */
export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'attendance.view');
	const y = url.searchParams.get('year');
	return { report: await attendanceReport(a, { year: y && /^\d{4}$/.test(y) ? Number(y) : undefined }), canRecord: a.perms.has('attendance.record') };
};
