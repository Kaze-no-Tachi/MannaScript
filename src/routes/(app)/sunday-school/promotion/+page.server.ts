import { requireAny } from '#lib/server/actor';
import { getSsSettings, promotionProposal } from '#lib/server/services/sundaySchool';
import type { PageServerLoad } from './$types';

/** Promotion Sunday: next year's classes for children and youth, reviewed and applied by the superintendent. */
export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'ss.edit');
	return { proposal: await promotionProposal(a), settings: await getSsSettings(a) };
};
