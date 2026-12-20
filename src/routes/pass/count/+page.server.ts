/** An usher's head count form, with a pass: the same form as Record a count, nothing else. */
import { requirePassJob } from '#lib/server/pass';
import { countForm } from '#lib/server/services/attendance';
import { passIdentity } from '../identity';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	// Outside service hours the page still opens and says when it opens; saving is refused.
	const { pass, window } = await requirePassJob(event, { usher: true }, { needOpen: false });
	return {
		window: window.open ? { open: true, message: '' } : { open: false, message: window.message },
		form: window.open ? await countForm(passIdentity(pass, event.locals.ip ?? null)) : null
	};
};
