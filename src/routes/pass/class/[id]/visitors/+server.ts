/**
 * Add a visitor to this class, with a teacher's pass (under /pass, where the pass cookie is sent). The
 * search finds only earlier visitors and prospects. Needs this class and an open service-hours window.
 */
import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { requirePassJob } from '#lib/server/pass';
import { addVisitor, findVisitor } from '#lib/server/services/sundaySchool';
import { passIdentity } from '../../../identity';

export const GET = api(async (event) => {
	const { pass } = await requirePassJob(event, { classId: event.params.id! });
	return json(await findVisitor(passIdentity(pass, event.locals.ip ?? null), event.params.id!, event.url.searchParams.get('q') ?? ''));
});

export const POST = api(async (event) => {
	const { pass } = await requirePassJob(event, { classId: event.params.id! });
	return json(await addVisitor(passIdentity(pass, event.locals.ip ?? null), event.params.id!, await event.request.json()), { status: 201 });
});
