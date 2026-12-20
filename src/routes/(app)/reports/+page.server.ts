import { can, requireAny } from '#lib/server/actor';
import { birthdaysAndAnniversaries, clerkReport, listSavedLists } from '#lib/server/services/reports';
import { fundReport } from '#lib/server/services/giving';
import { lastSundaySummary } from '#lib/server/services/attendance';
import { sundaySchoolReport } from '#lib/server/services/sundaySchool';
import { listCustomReports } from '#lib/server/reports/custom';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'people.view', 'giving.view');
	const now = new Date();
	const month = Number(url.searchParams.get('month') ?? now.getMonth() + 1);
	const year = Number(url.searchParams.get('year') ?? now.getFullYear());
	const givingYear = Number(url.searchParams.get('givingYear') ?? now.getFullYear());
	const people = can(a, 'people.view');
	return {
		month,
		year,
		givingYear,
		bulletin: people ? await birthdaysAndAnniversaries(a, month) : null,
		clerk: people ? await clerkReport(a, year) : null,
		lists: people ? await listSavedLists(a) : [],
		funds: can(a, 'giving.view') ? await fundReport(a, givingYear) : null,
		attendance: can(a, 'attendance.view') ? { last: await lastSundaySummary(a) } : null,
		sundaySchool: can(a, 'ss.view') ? await sundaySchoolReport(a, null) : null,
		canExport: can(a, 'people.view') || can(a, 'giving.view'),
		// My reports and Church reports (custom reports.md part 2).
		custom: await listCustomReports(a)
	};
};
