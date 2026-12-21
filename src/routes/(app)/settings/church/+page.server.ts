import { can, requireAny } from '#lib/server/actor';
import { getChurch, getEmailSettings, getSecurity, twoFactorRisk } from '#lib/server/services/settings';
import { getVisitationSettings } from '#lib/server/services/visits';
import { getSsSettings } from '#lib/server/services/sundaySchool';
import { getGivingSettings } from '#lib/server/services/batches';
import type { PageServerLoad } from './$types';
import { resourceUrl } from '#lib/server/mcp/tokens';
import { logoIsLight } from '#lib/server/services/branding';
import { listServices } from '#lib/server/services/attendance';

/** Church details: everything for admin.settings; the Giving section for giving.edit (the treasurer). */
export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'admin.settings', 'giving.edit');
	const admin = can(a, 'admin.settings');
	const church = admin ? await getChurch() : null;
	return {
		admin,
		mcpUrl: resourceUrl(),
		giving: can(a, 'giving.edit') ? await getGivingSettings(a) : null,
		twoFactorRisk: admin ? await twoFactorRisk(a) : null,
		settings: church,
		/** The logo for dark backgrounds is mostly light: it can't stand in on white paper. */
		logoLight: church ? await logoIsLight(church.logoKey) : false,
		security: admin ? await getSecurity(a) : null,
		email: admin ? await getEmailSettings(a) : null,
		visitation: admin ? await getVisitationSettings(a) : null,
		services: admin ? await listServices(a) : null,
		sundaySchool: admin ? await getSsSettings(a) : null,
		myEmail: a.email
	};
};
