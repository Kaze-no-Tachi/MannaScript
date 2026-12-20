import { can, requireAny } from '#lib/server/actor';
import { getPassSettings, listPassDevices, passHomeUrl } from '#lib/server/pass';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'admin.users');
	return { devices: await listPassDevices(a), settings: await getPassSettings(), canSettings: can(a, 'admin.settings'), home: passHomeUrl() };
};
