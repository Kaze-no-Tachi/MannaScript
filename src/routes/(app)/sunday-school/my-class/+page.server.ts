import { can, requireAny } from '#lib/server/actor';
import { classRoll, myClasses } from '#lib/server/services/sundaySchool';
import { today } from '#lib/server/services/common';
import { addDays, TEACHER_DAYS } from '#lib/sundaySchool';
import type { PageServerLoad } from './$types';

/** My class: the teacher's roll and weekly report (the superintendent can open any class here). */
export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'ss.class', 'ss.edit');
	const classes = await myClasses(a);
	const now = today();
	const asked = url.searchParams.get('class');
	const chosen = classes.find((c) => c.id === asked) ?? classes[0];
	const d = url.searchParams.get('date');
	const date = d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= now ? d : now;
	return {
		classes,
		roll: chosen ? await classRoll(a, chosen.id, date) : null,
		minDate: can(a, 'ss.edit') ? '' : addDays(now, -TEACHER_DAYS),
		maxDate: now
	};
};
