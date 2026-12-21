import { eq } from 'drizzle-orm';
import { listAudit } from '#lib/server/audit';
import { db, schema } from '#lib/server/db';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const before = url.searchParams.get('before') ? Number(url.searchParams.get('before')) : undefined;
	const entity = url.searchParams.get('entity') || undefined;
	// The table's sort goes to the server (the log is paged); listAudit whitelists the column.
	const sort = url.searchParams.get('sort');
	const dir = url.searchParams.get('dir');
	const offset = Number(url.searchParams.get('offset') ?? 0) || 0;
	// ?user=: what one user did (linked from their page in Settings › Users).
	const userId = url.searchParams.get('user') || undefined;
	const rows = await listAudit(locals.actor, { before, entity, userId, limit: 100, sort, dir, offset });
	const who = userId ? ((await db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, userId)))[0]?.name ?? 'this user') : null;
	return { rows, entity: entity ?? '', sorted: Boolean(sort), offset, user: userId ? { id: userId, name: who } : null };
};
