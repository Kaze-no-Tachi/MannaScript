import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { listAudit } from '$lib/server/audit';

export const GET = api(async ({ locals, url }) => {
	const n = (k: string) => (url.searchParams.get(k) ? Number(url.searchParams.get(k)) : undefined);
	return json(
		await listAudit(locals.actor, {
			entity: url.searchParams.get('entity') ?? undefined,
			entityId: url.searchParams.get('entityId') ?? undefined,
			before: n('before'),
			limit: n('limit')
		})
	);
});
