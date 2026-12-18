import { api } from '$lib/server/http';
import { rosterCsv } from '$lib/server/services/groups';

export const GET = api(async ({ locals, params }) => {
	const r = await rosterCsv(locals.actor, params.id!);
	return new Response(r.csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${r.fileName}"`, 'cache-control': 'no-store' } });
});
