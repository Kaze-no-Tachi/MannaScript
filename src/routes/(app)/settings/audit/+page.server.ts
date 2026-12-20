import { listAudit } from '#lib/server/audit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const before = url.searchParams.get('before') ? Number(url.searchParams.get('before')) : undefined;
	const entity = url.searchParams.get('entity') || undefined;
	// The table's sort goes to the server (the log is paged); listAudit whitelists the column.
	const sort = url.searchParams.get('sort');
	const dir = url.searchParams.get('dir');
	const offset = Number(url.searchParams.get('offset') ?? 0) || 0;
	return { rows: await listAudit(locals.actor, { before, entity, limit: 100, sort, dir, offset }), entity: entity ?? '', sorted: Boolean(sort), offset };
};
