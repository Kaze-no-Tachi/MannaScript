/** Send this class's report for a Sunday, with a teacher's pass. Needs this class and an open window. */
import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { requirePassJob } from '#lib/server/pass';
import { saveClassReport } from '#lib/server/services/sundaySchool';
import { passIdentity } from '../../../identity';

export const PUT = api(async (event) => {
	const { pass } = await requirePassJob(event, { classId: event.params.id! });
	return json(await saveClassReport(passIdentity(pass, event.locals.ip ?? null), event.params.id!, await event.request.json()));
});
