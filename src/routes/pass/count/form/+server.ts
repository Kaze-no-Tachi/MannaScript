/**
 * The count form's data and saving, for an usher's pass. Under /pass because the pass cookie is sent only
 * there. Both need the usher job and an open service-hours window.
 */
import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { requirePassJob } from '#lib/server/pass';
import { countForm, saveCount } from '#lib/server/services/attendance';
import { passIdentity } from '../../identity';

export const GET = api(async (event) => {
	const { pass } = await requirePassJob(event, { usher: true });
	return json(await countForm(passIdentity(pass, event.locals.ip ?? null), event.url.searchParams.get('date') ?? undefined));
});

export const POST = api(async (event) => {
	const { pass } = await requirePassJob(event, { usher: true });
	const r = await saveCount(passIdentity(pass, event.locals.ip ?? null), await event.request.json());
	return json(r, { status: r.created ? 201 : 200 });
});
