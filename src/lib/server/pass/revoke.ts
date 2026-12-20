/**
 * A pass ends when its person leaves the church book: removed (soft deleted), died, dismissed, or no
 * longer a member or attender. Called in the same transaction as those changes. Writes an audit row only
 * when a device was actually revoked, so other changes keep their one audit row.
 */
import { and, eq, isNull, sql } from 'drizzle-orm';
import { schema, type Q } from '../db';
import { audit } from '../audit';
import type { Actor } from '../actor';
import { isAssignableSql } from '../services/workers';

export async function revokePassesIfGone(q: Q, actor: Pick<Actor, 'userId' | 'name' | 'ip'> | null, personId: string) {
	const any = await q.execute(sql`
		select 1 from pass_device where person_id = ${personId} and revoked_at is null
		union all select 1 from pass_login where person_id = ${personId} and used_at is null and expires_at > now() limit 1`);
	if (!any.rows.length) return 0;
	const still = await q.execute(sql`select 1 from person p where p.id = ${personId} and ${isAssignableSql()}`);
	if (still.rows.length) return 0;
	const now = new Date();
	const gone = await q
		.update(schema.passDevice)
		.set({ revokedAt: now, revokedBy: 'system' })
		.where(and(eq(schema.passDevice.personId, personId), isNull(schema.passDevice.revokedAt)))
		.returning({ id: schema.passDevice.id });
	// Sign-in links not yet used stop too.
	await q.update(schema.passLogin).set({ expiresAt: now }).where(and(eq(schema.passLogin.personId, personId), isNull(schema.passLogin.usedAt), sql`${schema.passLogin.expiresAt} > now()`));
	if (gone.length) {
		await audit(q, actor, { action: 'delete', entity: 'pass_device', entityId: gone.length === 1 ? gone[0].id : null, meta: { personId, revoked: gone.map((g) => g.id), reason: 'no longer a living member or attender' } });
	}
	return gone.length;
}
