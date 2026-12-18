import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { reopenBatch } from '$lib/server/services/batches';

/** Body: { reason }. Treasurer only; the reason goes in the audit log. */
export const POST = api(async ({ locals, params, request }) => json(await reopenBatch(locals.actor, params.id!, await request.json())));
