import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { attendanceReport } from '#lib/server/services/attendance';

export const GET = api(async ({ locals, url }) => {
	const y = url.searchParams.get('year');
	return json(await attendanceReport(locals.actor, { year: y && /^\d{4}$/.test(y) ? Number(y) : undefined }));
});
