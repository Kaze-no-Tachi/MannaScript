import { error } from '@sveltejs/kit';
import { requireAny } from '#lib/server/actor';
import { builderOptions, getCustomReport } from '#lib/server/reports/custom';
import { BUILDER_ANY } from '#lib/reportFields';
import type { PageServerLoad } from './$types';

/** Change a custom report: only its owner can. */
export const load: PageServerLoad = async ({ locals, params }) => {
	const a = requireAny(locals.actor, ...BUILDER_ANY);
	const r = await getCustomReport(a, params.id);
	if (!r.mine) error(403, 'Only the person who made this report can change it. Save a copy of it as your own instead.');
	const { id, mine: _m, updatedAt: _u, ...def } = r;
	return { id, def, options: await builderOptions(a) };
};
