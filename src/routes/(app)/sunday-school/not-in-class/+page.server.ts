import { requireAny } from '#lib/server/actor';
import { notInClass } from '#lib/server/services/sundaySchool';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => notInClass(requireAny(locals.actor, 'ss.view'), url.searchParams.get('audience') ?? 'adult');
