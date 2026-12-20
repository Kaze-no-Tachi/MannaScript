import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { setFollowUp } from '#lib/server/services/visits';

/** Body: { assignee? ("person:<id>", "team:<id>" or ""), nextStep?, nextStepDue? }. */
export const PATCH = api(async ({ locals, params, request }) => json(await setFollowUp(locals.actor, params.id!, await request.json())));
