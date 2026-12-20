import { findStandardReport, runStandardReport, SECTION_LABEL } from '#lib/server/reports/standard';
import { today } from '#lib/server/services/common';
import { rangeFromParams } from '#lib/reports';
import type { PageServerLoad } from './$types';

/** One standard report on screen, for the range in the URL (This year when none). */
export const load: PageServerLoad = async ({ locals, params, url }) => {
	const report = await runStandardReport(locals.actor, params.id, rangeFromParams(url.searchParams, today()), 'screen');
	const def = findStandardReport(params.id)!;
	return { report, usesRange: def.usesRange, section: SECTION_LABEL[def.section], description: def.description, query: url.search };
};
