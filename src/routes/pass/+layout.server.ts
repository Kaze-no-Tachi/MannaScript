/**
 * Pages for a phone that holds a pass (passes.md). Outside the signed-in app: no sidebar, nothing else of
 * MannaScript. Headers (noindex, no-store, no-referrer) and the rate limit are set in hooks.server.ts.
 */
import { loadPass } from '#lib/server/pass';
import { getChurch } from '#lib/server/services/settings';
import { logoDataUrl } from '#lib/server/services/branding';
import type { LayoutServerLoad } from './$types';

/** The logo as a small data URL (no session to fetch it with), made once per logo. */
let logo: { key: string | null; url: string | null } | null = null;

export const load: LayoutServerLoad = async (event) => {
	const church = await getChurch();
	if (!logo || logo.key !== church.logoKey) logo = { key: church.logoKey, url: church.logoKey ? await logoDataUrl() : null };
	const pass = await loadPass(event);
	return {
		church: { name: church.shortName || church.name, logo: logo.url },
		who: pass ? pass.person.name : null
	};
};
