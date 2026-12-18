import { can, canAny, requireAny } from '$lib/server/actor';
import { depositAccounts, listDeposits, undeposited } from '$lib/server/services/deposits';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'giving.batch', 'giving.entry', 'giving.view');
	const y = url.searchParams.get('year');
	return {
		list: await listDeposits(a, y ? Number(y) : undefined),
		waiting: await undeposited(a),
		accounts: await depositAccounts(),
		canBuild: canAny(a, 'giving.batch', 'giving.entry', 'giving.edit'),
		canAccounts: can(a, 'giving.edit')
	};
};
