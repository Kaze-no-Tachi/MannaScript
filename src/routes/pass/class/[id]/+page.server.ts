/** A teacher's class (My class) with a pass: the roll and this Sunday's report for this class only. */
import { requirePassJob } from '#lib/server/pass';
import { classRoll, myClasses } from '#lib/server/services/sundaySchool';
import { today } from '#lib/server/services/common';
import { addDays, TEACHER_DAYS } from '#lib/sundaySchool';
import { passIdentity } from '../../identity';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	// Outside service hours the page still opens and says when it opens; the roll and saving wait.
	const { pass, window } = await requirePassJob(event, { classId: event.params.id }, { needOpen: false });
	const cls = pass.jobs.classes.find((c) => c.id === event.params.id)!;
	const shut = { cls, window: { open: false, message: window.open ? '' : window.message }, classes: [], roll: null, minDate: '', maxDate: '' };
	if (!window.open) return shut;
	const who = passIdentity(pass, event.locals.ip ?? null);
	const now = today();
	const d = event.url.searchParams.get('date');
	const minDate = addDays(now, -TEACHER_DAYS);
	const date = d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= now && d >= minDate ? d : now;
	return { cls, window: { open: true, message: '' }, classes: await myClasses(who), roll: await classRoll(who, cls.id, date), minDate, maxDate: now };
};
