import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { dismissCheck } from '#lib/server/services/readiness';

/** Dismisses a readiness item, or brings it back: { dismissed: boolean }. */
export const PUT = api(async ({ locals, request, params }) => json(await dismissCheck(locals.actor, params.key ?? '', await request.json())));
