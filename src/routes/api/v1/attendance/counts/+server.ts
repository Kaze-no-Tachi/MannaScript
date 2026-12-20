import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { saveCount } from '#lib/server/services/attendance';

/** Enter or correct a head count (one per service per date): 201 when new, 200 when it changed one. */
export const POST = api(async ({ locals, request }) => {
	const r = await saveCount(locals.actor, await request.json());
	return json(r, { status: r.created ? 201 : 200 });
});
