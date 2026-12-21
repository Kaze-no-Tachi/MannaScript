import { error } from '@sveltejs/kit';
import { describeUnsubscribe, unsubscribe } from '#lib/server/email/prefs';
import { clientIp } from '#lib/server/signin';
import type { Actions, PageServerLoad } from './$types';

/**
 * The link at the bottom of a digest. Opening it changes nothing (mail systems open links to scan them);
 * the one button stops that digest for that person only. No sign-in needed: the link is signed.
 */
export const load: PageServerLoad = async ({ params }) => {
	const d = await describeUnsubscribe(params.token);
	if (!d) error(404, 'That link is not valid.');
	return d;
};

export const actions: Actions = {
	default: async (event) => {
		const r = await unsubscribe(event.params.token, clientIp(event));
		return { done: true, label: r.label };
	}
};
