import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { workerAssignments } from '$lib/server/services/visitLinks';

/** A worker's current assignments, to choose the stops a link covers. */
export const GET = api(async ({ locals, params }) => json(await workerAssignments(locals.actor, params.id!)));
