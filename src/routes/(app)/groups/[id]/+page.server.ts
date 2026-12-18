import { getGroup } from '$lib/server/services/groups';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => getGroup(locals.actor, params.id);
