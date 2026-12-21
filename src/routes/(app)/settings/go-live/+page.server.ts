import { goLivePage } from '#lib/server/services/readiness';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => goLivePage(locals.actor);
