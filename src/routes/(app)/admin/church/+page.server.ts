import { requireAny } from '$lib/server/actor';
import { getChurch, getEmailSettings, getSecurity } from '$lib/server/services/settings';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'admin.settings');
	return { settings: await getChurch(), security: await getSecurity(a), email: await getEmailSettings(a), myEmail: a.email };
};
