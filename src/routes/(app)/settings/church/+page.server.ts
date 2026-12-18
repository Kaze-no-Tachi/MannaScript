import { requireAny } from '$lib/server/actor';
import { getChurch, getEmailSettings, getSecurity, twoFactorRisk } from '$lib/server/services/settings';
import { getVisitationSettings } from '$lib/server/services/visits';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'admin.settings');
	return { twoFactorRisk: await twoFactorRisk(a), settings: await getChurch(), security: await getSecurity(a), email: await getEmailSettings(a), visitation: await getVisitationSettings(a), myEmail: a.email };
};
