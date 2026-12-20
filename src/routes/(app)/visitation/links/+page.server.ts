import { requireAny } from '#lib/server/actor';
import { listVisitLinks, endOfToday } from '#lib/server/services/visitLinks';
import { listWorkers } from '#lib/server/services/workers';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'visitation.log');
	const workers = await listWorkers(a);
	return {
		// Workers without an account first: they are who visit links are for.
		workers: [...workers.filter((w) => !w.userId), ...workers.filter((w) => w.userId)],
		links: await listVisitLinks(a),
		defaultExpires: endOfToday().toISOString(),
		worker: url.searchParams.get('worker') ?? ''
	};
};
