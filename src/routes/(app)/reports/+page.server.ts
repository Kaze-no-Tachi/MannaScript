import { can, canAny, requireAny } from '#lib/server/actor';
import { birthdaysAndAnniversaries, clerkReport, listSavedLists } from '#lib/server/services/reports';
import { lastSundaySummary } from '#lib/server/services/attendance';
import { sundaySchoolReport } from '#lib/server/services/sundaySchool';
import { SECTION_LABEL, standardReportsFor, type ReportSection } from '#lib/server/reports/standard';
import { listCustomReports } from '#lib/server/reports/custom';
import type { PageServerLoad } from './$types';

const SECTIONS: ReportSection[] = ['church_book', 'outreach', 'attendance', 'giving', 'people'];

/**
 * Reports, by section: Church book, Outreach, Attendance, Giving, People, then My reports (custom
 * reports). Each section lists the standard reports this person may open; a section with nothing they
 * may see isn't shown. The annual clerk's report, the Sunday school report, the attendance report and
 * birthdays and anniversaries stay where they were, inside their sections.
 */
export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'people.view', 'giving.view', 'attendance.view', 'ss.view');
	const now = new Date();
	const month = Number(url.searchParams.get('month') ?? now.getMonth() + 1);
	const year = Number(url.searchParams.get('year') ?? now.getFullYear());
	const people = can(a, 'people.view');
	const mine = standardReportsFor(a);
	return {
		month,
		year,
		sections: SECTIONS.map((s) => ({ key: s, label: SECTION_LABEL[s], reports: mine.filter((r) => r.section === s).map((r) => ({ id: r.id, title: r.title, description: r.description })) })),
		bulletin: people ? await birthdaysAndAnniversaries(a, month) : null,
		clerk: people ? await clerkReport(a, year) : null,
		lists: people ? await listSavedLists(a) : [],
		attendance: can(a, 'attendance.view') ? { last: await lastSundaySummary(a) } : null,
		sundaySchool: can(a, 'ss.view') ? await sundaySchoolReport(a, null) : null,
		canExport: can(a, 'people.view') || can(a, 'giving.view'),
		// My reports and Church reports (custom reports.md part 2), for those who may build reports; a
		// Sunday school role that sees only class reports has none.
		custom: canAny(a, 'people.view', 'giving.view', 'attendance.view') ? await listCustomReports(a) : null
	};
};
