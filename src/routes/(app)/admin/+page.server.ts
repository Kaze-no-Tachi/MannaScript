import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent }) => {
	const { adminCan } = await parent();
	redirect(303, adminCan.users ? '/admin/users' : adminCan.settings ? '/admin/church' : '/admin/audit');
};
