import { can, requireAny } from '#lib/server/actor';
import { listVisitors, staleDays, visitationWorkers } from '#lib/server/services/visits';
import { missedYou } from '#lib/server/services/letters';
import type { PageServerLoad } from './$types';

/** Visits and follow-up: the follow-up lists from the Visitors page and the dashboard, in one place. */
export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'people.view');
	const days = await staleDays();
	const mine = can(a, 'visitation.log') ? await listVisitors(a, { filter: 'mine' }) : null;
	return {
		days,
		canVisit: can(a, 'visitation.log'),
		canLetter: can(a, 'letters.send'),
		// Members missing from the class roll for 4 weeks, when the roll is being taken (Letters: We missed you).
		missed: await missedYou(a),
		pickers: can(a, 'visitation.log') ? await visitationWorkers(a) : { workers: [], teams: [] },
		mine,
		overdue: await listVisitors(a, { filter: 'overdue' }),
		// "Not contacted in N days": visitors and prospects only.
		stale: await listVisitors(a, { filter: 'stale', status: 'new', days }),
		saved: await listVisitors(a, { filter: 'saved' })
	};
};
