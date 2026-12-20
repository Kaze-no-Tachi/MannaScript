import { getDeposit } from '#lib/server/services/deposits';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => getDeposit(locals.actor, params.id);
