/**
 * Append-only audit log. Call `audit()` inside the same transaction as the change it records.
 * The database rejects UPDATE, DELETE and TRUNCATE on audit_log (migration 0001).
 */
import { and, desc, eq, lt, notInArray, sql, type SQL } from 'drizzle-orm';
import { db, schema, type Q } from './db';
import { can, requireAny, type Actor } from './actor';
import type { Permission } from '#lib/permissions';

export type AuditAction =
	| 'create'
	| 'update'
	| 'delete'
	| 'move'
	| 'sign_in'
	| 'sign_in_failed'
	| 'sign_out'
	| 'two_factor_enabled'
	| 'two_factor_disabled'
	| 'password_reset_link'
	| 'password_reset'
	| 'export'
	| 'import'
	| 'backup'
	| 'restore'
	| 'pdf'
	| 'close'
	| 'reopen'
	| 'sign_off'
	| 'email'
	| 'void'
	| 'disable'
	| 'enable'
	| 'open'
	/** One record folded into another (an account placeholder into the real person). */
	| 'merge'
	/** A tool call from an MCP client (entity mcp, or mcp:giving for tools that read giving). */
	| 'mcp';

/** Entities whose audit rows carry giving data. */
export const GIVING_ENTITIES = ['report:giving', 'mcp:giving', 'giving_unit', 'envelope_assignment', 'fund', 'contribution', 'import:giving', 'giving_batch', 'batch_entry', 'statement_run', 'faith_promise', 'direct_gift', 'statement', 'deposit'];
/**
 * Rows of shared entity types (settings, printed PDFs) that carry giving data, by entity id: the giving,
 * deposit and statement settings, and deposit, receipt and statement PDFs.
 */
export const GIVING_ENTITY_IDS: Record<string, string[]> = {
	setting: ['giving', 'deposits', 'statements'],
	pdf: ['deposit_report', 'deposit_slip', 'benefit_receipt', 'statements', 'statement', 'statement_preview']
};
/** Entities whose audit rows carry pastoral notes. */
export const PASTORAL_ENTITIES = ['pastoral_note'];

/**
 * The audit rows an actor may not see because of what they hold: giving rows without a giving
 * permission, pastoral rows without pastoral.view, spiritual rows without spiritual.view, plus any
 * entity types in alsoHide. Returns a condition to AND into the query, or undefined when nothing is hidden.
 */
export function auditVisible(a: Actor, alsoHide: string[] = []): SQL | undefined {
	const seesGiving = can(a, 'giving.view');
	const hidden = [...alsoHide];
	if (!seesGiving) hidden.push(...GIVING_ENTITIES);
	if (!can(a, 'pastoral.view')) hidden.push(...PASTORAL_ENTITIES);
	if (!can(a, 'spiritual.view')) hidden.push('spiritual_record');
	const where: SQL[] = [];
	if (hidden.length) where.push(notInArray(schema.auditLog.entity, [...new Set(hidden)]));
	if (!seesGiving) {
		for (const [entity, ids] of Object.entries(GIVING_ENTITY_IDS)) {
			where.push(sql`not (${schema.auditLog.entity} = ${entity} and coalesce(${schema.auditLog.entityId}, '') in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}))`);
		}
	}
	return where.length ? and(...where) : undefined;
}

/** Plain-JSON copy (dates to strings, drops undefined) so before and after compare cleanly. */
export function snap<T>(v: T): unknown {
	if (v === undefined || v === null) return null;
	return JSON.parse(JSON.stringify(v));
}

export async function audit(
	q: Q,
	actor: Pick<Actor, 'userId' | 'name' | 'ip'> | null,
	e: {
		action: AuditAction;
		entity: string;
		entityId?: string | null;
		before?: unknown;
		after?: unknown;
		meta?: unknown;
	}
) {
	await q.insert(schema.auditLog).values({
		userId: actor?.userId ?? null,
		userName: actor?.name ?? null,
		action: e.action,
		entity: e.entity,
		entityId: e.entityId ?? null,
		before: snap(e.before) as object | null,
		after: snap(e.after) as object | null,
		meta: snap(e.meta) as object | null,
		ip: actor?.ip ?? null
	});
}

/**
 * Record history a user without audit.view may read, by entity type, and the permission it needs.
 * Users, roles, sessions (sign-ins), settings, imports, exports and backups are not here: only
 * holders of audit.view see those.
 */
const RECORD_HISTORY: Record<string, Permission> = {
	person: 'people.view',
	household: 'people.view',
	relationship: 'people.view',
	membership_event: 'people.view',
	custom_field: 'people.view',
	spiritual_record: 'spiritual.view',
	visit: 'people.view',
	follow_up: 'people.view',
	pastoral_note: 'pastoral.view',
	giving_unit: 'giving.view',
	envelope_assignment: 'giving.view',
	fund: 'giving.view',
	contribution: 'giving.view',
	giving_batch: 'giving.view',
	batch_entry: 'giving.view'
};

export type AuditRow = typeof schema.auditLog.$inferSelect;

/**
 * Audit rows the actor may read.
 * - With audit.view: the whole log, minus giving, pastoral and spiritual rows unless the actor also holds those
 *   permissions (giving rows include deposits and the giving settings and PDFs: see auditVisible).
 * - Without it: only the history of one record (entity and entityId both given) of a type the actor can already open.
 *   IP addresses are left out.
 */
/** Columns the audit table can be sorted by on the server. Never interpolated from the request. */
const AUDIT_SORT: Record<string, SQL> = {
	when: sql`${schema.auditLog.at}`,
	who: sql`lower(${schema.auditLog.userName})`,
	what: sql`${schema.auditLog.action}`,
	record: sql`${schema.auditLog.entity}`
};

export async function listAudit(
	actor: Actor | null,
	opts: { entity?: string; entityId?: string; userId?: string; before?: number; limit?: number; sort?: string | null; dir?: string | null; offset?: number } = {}
): Promise<AuditRow[]> {
	const a = requireAny(actor);
	const full = can(a, 'audit.view');
	const where: SQL[] = [];
	// What one user did: the whole log's view, so audit.view only.
	if (opts.userId) requireAny(a, 'audit.view');
	if (!full) {
		const need = opts.entity ? RECORD_HISTORY[opts.entity] : undefined;
		if (!opts.entity || !opts.entityId || !need) requireAny(a, 'audit.view');
		requireAny(a, need!);
	}
	const visible = auditVisible(a);
	if (visible) where.push(visible);
	if (opts.entity) where.push(eq(schema.auditLog.entity, opts.entity));
	if (opts.entityId) where.push(eq(schema.auditLog.entityId, opts.entityId));
	if (opts.userId) where.push(eq(schema.auditLog.userId, opts.userId));
	if (opts.before) where.push(lt(schema.auditLog.id, opts.before));
	// The table's sort (Settings › Audit log is paged, so it sorts here): whitelisted columns only.
	const col = opts.sort && Object.hasOwn(AUDIT_SORT, opts.sort) ? AUDIT_SORT[opts.sort] : undefined;
	const order = col ? [opts.dir === 'desc' ? sql`${col} desc nulls last` : sql`${col} asc nulls last`, desc(schema.auditLog.id)] : [desc(schema.auditLog.id)];
	const rows = await db
		.select()
		.from(schema.auditLog)
		.where(where.length ? and(...where) : sql`true`)
		.orderBy(...order)
		.limit(Math.min(opts.limit ?? 100, 500))
		.offset(col ? Math.max(0, Math.floor(opts.offset ?? 0)) : 0);
	return full ? rows : rows.map((r) => ({ ...r, ip: null }));
}
