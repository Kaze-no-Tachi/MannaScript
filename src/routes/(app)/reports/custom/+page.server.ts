import { requireAny } from '#lib/server/actor';
import { listCustomReports } from '#lib/server/reports/custom';
import { BUILDER_ANY } from '#lib/reportFields';
import type { PageServerLoad } from './$types';

/** Custom reports: mine, and Church reports shared with one of my roles. */
export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, ...BUILDER_ANY);
	return { reports: await listCustomReports(a) };
};
