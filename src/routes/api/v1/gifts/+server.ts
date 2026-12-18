import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { giftsOutsideOfferings, recordGift } from '$lib/server/services/gifts';

/** Gifts outside offerings in a date range (?from=&to=), for matching to bank deposits. */
export const GET = api(async ({ locals, url }) => json(await giftsOutsideOfferings(locals.actor, { from: url.searchParams.get('from') ?? undefined, to: url.searchParams.get('to') ?? undefined })));
/** Record a gift: one gift outside any offering. */
export const POST = api(async ({ locals, request }) => json(await recordGift(locals.actor, await request.json()), { status: 201 }));
