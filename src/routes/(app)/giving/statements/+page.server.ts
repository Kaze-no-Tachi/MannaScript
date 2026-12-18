import { requireAny } from '$lib/server/actor';
import { getStatementSettings, listRuns, statementsOverview } from '$lib/server/services/statements';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'giving.view');
	const y = url.searchParams.get('year');
	return {
		overview: await statementsOverview(a, y ? Number(y) : undefined),
		runs: await listRuns(a),
		settings: await getStatementSettings(a)
	};
};
