import { listAudit } from '$lib/server/audit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const before = url.searchParams.get('before') ? Number(url.searchParams.get('before')) : undefined;
	const entity = url.searchParams.get('entity') || undefined;
	return { rows: await listAudit(locals.actor, { before, entity, limit: 100 }), entity: entity ?? '' };
};
