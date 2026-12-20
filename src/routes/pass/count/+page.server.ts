/** An usher's head count form, with a pass. Placeholder until the count form is wired in. */
import { requirePassJob } from '#lib/server/pass';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	// Outside service hours the page still opens and says when it opens; writes are refused.
	const { window } = await requirePassJob(event, { usher: true }, { needOpen: false });
	return { window: window.open ? { open: true, message: '' } : { open: false, message: window.message } };
};
