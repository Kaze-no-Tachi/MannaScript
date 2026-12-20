import { requireAny } from '#lib/server/actor';
import { getCustomReport, runCustomReport } from '#lib/server/reports/custom';
import { today } from '#lib/server/services/common';
import { BUILDER_ANY } from '#lib/reportFields';
import { rangeFromParams } from '#lib/reports';
import type { PageServerLoad } from './$types';

/** A saved report, run now for whoever opens it (theirs, or shared with one of their roles). */
export const load: PageServerLoad = async ({ locals, params, url }) => {
	const a = requireAny(locals.actor, ...BUILDER_ANY);
	const def = await getCustomReport(a, params.id);
	const range = def.filters.date && url.searchParams.has('range') ? rangeFromParams(url.searchParams, today()) : null;
	const report = await runCustomReport(a, params.id, { range, output: 'screen' });
	return { def, report };
};
