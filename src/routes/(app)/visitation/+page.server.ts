import { toVisitationHome } from '#lib/server/visitationHome';
import type { PageServerLoad } from './$types';

/** The Visitation menu label goes to the follow-up lists. */
export const load: PageServerLoad = async ({ locals }) => toVisitationHome(locals.actor);
