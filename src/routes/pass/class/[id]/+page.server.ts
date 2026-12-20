/** A teacher's class (My class), with a pass. Placeholder until My class is wired in. */
import { requirePassJob } from '#lib/server/pass';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { pass, window } = await requirePassJob(event, { classId: event.params.id }, { needOpen: false });
	const cls = pass.jobs.classes.find((c) => c.id === event.params.id)!;
	return { cls, window: window.open ? { open: true, message: '' } : { open: false, message: window.message } };
};
