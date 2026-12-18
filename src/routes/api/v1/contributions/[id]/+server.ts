import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { getContribution } from '$lib/server/services/giving';

// No PATCH or DELETE: imported gifts are corrected with /void (Treasurer, with a reason);
// gifts in an offering are corrected inside the offering.
export const GET = api(async ({ locals, params }) => json(await getContribution(locals.actor, params.id!)));
