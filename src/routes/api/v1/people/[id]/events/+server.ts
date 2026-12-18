import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { recordEvent } from '$lib/server/services/churchbook';

/** Record an event: Saved, Baptized, or a church book entry (received by experience and baptism writes the baptism too). */
export const POST = api(async ({ locals, params, request }) => json(await recordEvent(locals.actor, params.id!, await request.json()), { status: 201 }));
