import { can, requireAny } from '#lib/server/actor';
import { listVisitors, staleDays, visitationWorkers } from '#lib/server/services/visits';
import type { PageServerLoad } from './$types';

/** Visits and follow-up: the follow-up lists from the Visitors page and the dashboard, in one place. */
export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'people.view');
	const days = await staleDays();
	const mine = can(a, 'visitation.log') ? await listVisitors(a, { filter: 'mine' }) : null;
	return {
		days,
		canVisit: can(a, 'visitation.log'),
		pickers: can(a, 'visitation.log') ? await visitationWorkers(a) : { workers: [], teams: [] },
		mine,
		overdue: await listVisitors(a, { filter: 'overdue' }),
		stale: await listVisitors(a, { filter: 'stale', days }),
		saved: await listVisitors(a, { filter: 'saved' })
	};
};
