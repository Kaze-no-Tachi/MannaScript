import { requireAny } from '#lib/server/actor';
import { overview } from '#lib/server/services/sundaySchool';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => overview(requireAny(locals.actor, 'ss.view'));
