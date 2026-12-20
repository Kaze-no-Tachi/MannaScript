import { visitorFunnelList } from '#lib/server/reports/standard';
import { today } from '#lib/server/services/common';
import { rangeFromParams } from '#lib/reports';
import type { PageServerLoad } from './$types';

/** The people behind one count of the visitor funnel. */
export const load: PageServerLoad = async ({ locals, params, url }) => ({
	report: await visitorFunnelList(locals.actor, params.step, rangeFromParams(url.searchParams, today())),
	back: `/reports/visitor-funnel${url.search}`
});
