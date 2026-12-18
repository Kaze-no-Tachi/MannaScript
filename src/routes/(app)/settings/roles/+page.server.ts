import { listRoles } from '$lib/server/services/roles';
import { PERMISSIONS } from '$lib/permissions';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({ roles: await listRoles(locals.actor), permissions: PERMISSIONS });
