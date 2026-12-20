import { requireAny } from '#lib/server/actor';
import { builderOptions, getCustomReport } from '#lib/server/reports/custom';
import { BUILDER_ANY } from '#lib/reportFields';
import type { PageServerLoad } from './$types';

/** Build a new custom report, or (?from=<id>) start from a copy of one I can open, shared with nobody. */
export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, ...BUILDER_ANY);
	const from = url.searchParams.get('from');
	let initial = null;
	if (from) {
		const { id: _id, mine: _m, updatedAt: _u, ...def } = await getCustomReport(a, from);
		initial = { ...def, name: `Copy of ${def.name}`.slice(0, 120), sharedRoles: [] };
	}
	return { options: await builderOptions(a), initial };
};
