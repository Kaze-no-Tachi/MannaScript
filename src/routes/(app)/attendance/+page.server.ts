import { requireAny } from '#lib/server/actor';
import { countForm } from '#lib/server/services/attendance';
import type { PageServerLoad } from './$types';

/** Record a count: the head count for a service, for an usher at the back of the room (attendance.record). */
export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'attendance.record');
	const date = url.searchParams.get('date');
	return { form: await countForm(a, date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined), canReport: a.perms.has('attendance.view') };
};
