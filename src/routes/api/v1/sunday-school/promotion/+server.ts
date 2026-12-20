import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { applyPromotion, promotionProposal } from '#lib/server/services/sundaySchool';

export const GET = api(async ({ locals }) => json(await promotionProposal(locals.actor)));
/** Applies promotion: { moves: [{ personId, from, to }] } (to null leaves the class without a new one). */
export const POST = api(async ({ locals, request }) => json(await applyPromotion(locals.actor, await request.json())));
