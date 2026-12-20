import { toVisitationHome } from '#lib/server/visitationHome';
import type { PageServerLoad } from './$types';

/** /visits, a short path people type: the follow-up lists. */
export const load: PageServerLoad = async ({ locals }) => toVisitationHome(locals.actor);
