import { can, requireAny } from '$lib/server/actor';
import { BUCKET_LABEL, myVisits } from '$lib/server/services/myVisits';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'visitation.log');
	return { ...(await myVisits(a)), labels: BUCKET_LABEL, canPrint: can(a, 'visitation.log') };
};
