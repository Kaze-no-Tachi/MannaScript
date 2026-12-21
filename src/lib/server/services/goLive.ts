/**
 * Settings, Go live: removing the demo church before real records go in.
 *
 * Every row the seed made carries demo = true (seed.ts; migration 0032 marked older installs). The dry run
 * works out exactly what would go, and lists every real record that touches a demo one. Each of those
 * either has a fixed outcome (a link row goes with the demo record; a reference to it is cleared and the
 * real record kept) or needs a choice: keep the demo record (it becomes real), remove the real record too,
 * or, for a real person in a demo household, move them to a new household. Nothing is changed until the
 * removal itself, which takes a backup first, deletes in one transaction in dependency order, and then
 * deletes the demo rows' stored files. One audit row records the counts and the backup's name.
 *
 * The engine is generic: it reads the foreign keys from the database catalog, so a table added later is
 * covered, and anything without a policy below needs a choice (the safe default).
 */
import { error } from '@sveltejs/kit';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, type Q } from '../db';
import { audit } from '../audit';
import { can, requireAny, type Actor } from '../actor';
import { getChurch } from './settings';
import { fmtDate, fmtMoney } from '#lib/format';
import { EVENT_LABEL } from '#lib/churchbook';

// ---------------------------------------------------------------------------
// What carries the flag, and how a real row that points at a demo row is handled
// ---------------------------------------------------------------------------

interface TableInfo {
	/** SQL for the row's key as text (composite keys are joined with |). */
	key: string;
	one: string;
	many: string;
	/** Giving data: details are shown only to someone with giving.view. */
	giving?: boolean;
}

const t = (one: string, many: string, more: Partial<TableInfo> = {}): TableInfo => ({ key: 'id::text', one, many, ...more });

/** Tables with the demo flag, in the order the dry run lists them. */
export const DEMO_TABLES: Record<string, TableInfo> = {
	household: t('household', 'households'),
	person: t('person', 'people'),
	contribution: t('gift', 'gifts', { giving: true }),
	user: t('user', 'users'),
	giving_unit: t('giving unit', 'giving units', { giving: true }),
	envelope_assignment: t('envelope number', 'envelope numbers', { giving: true }),
	fund: t('fund', 'funds', { giving: true }),
	faith_promise: t('faith promise', 'faith promises', { giving: true }),
	giving_batch: t('offering', 'offerings', { giving: true }),
	deposit: t('deposit', 'deposits', { giving: true }),
	statement_run: t('statement run', 'statement runs', { giving: true }),
	statement: t('statement', 'statements', { giving: true }),
	membership_event: t('church book entry', 'church book entries'),
	spiritual_record: t('salvation or baptism record', 'salvation and baptism records'),
	household_history: t('household history entry', 'household history entries'),
	relationship: t('family link', 'family links'),
	group: t('group or class', 'groups and classes'),
	group_member: t('group or class place', 'group and class places'),
	group_attendance: t('class roll mark', 'class roll marks'),
	ss_report: t('class report', 'class reports'),
	service_count: t('service count', 'service counts'),
	visit: t('visit', 'visits'),
	visit_link: t('visit link', 'visit links'),
	visit_report: t('visit report', 'visit reports'),
	assignment_notice: t('follow-up notice', 'follow-up notices'),
	pastoral_note: t('pastoral note', 'pastoral notes'),
	tag: t('tag', 'tags'),
	person_tag: t('tag on a person', 'tags on people', { key: "person_id::text || '|' || tag_id::text" }),
	household_tag: t('tag on a household', 'tags on households', { key: "household_id::text || '|' || tag_id::text" }),
	saved_list: t('saved list', 'saved lists'),
	report: t('custom report', 'custom reports'),
	letter_batch: t('letter request', 'letter requests'),
	letter_log: t('letter', 'letters'),
	document: t('document', 'documents')
};

/** Rows without the flag that go with a demo person: their passes. */
const AUX_TABLES: Record<string, TableInfo> = {
	pass_device: t('pass', 'passes'),
	pass_login: t('pass sign-in link', 'pass sign-in links')
};
const ALL_TABLES: Record<string, TableInfo> = { ...DEMO_TABLES, ...AUX_TABLES };

/**
 * What happens to a real row whose column points at a demo row, by "table.column".
 * drop: a row that only links two records goes with the demo one. cascade: it exists only for the demo
 * record (a pass, a notice, a link made for a demo worker) and goes with it. unlink: kept, the column
 * cleared. household: a real person in a demo household (a choice that includes a new household).
 * user: a demo user someone did real work with is closed instead of deleted (their name stays on it).
 * Anything else needs a choice: keep the demo record, or remove the real one too.
 */
type Policy = 'drop' | 'cascade' | 'unlink' | 'household' | 'user' | 'choose';
export const POLICY: Record<string, Policy> = {
	'household_history.person_id': 'drop',
	'household_history.household_id': 'drop',
	'relationship.person_id': 'drop',
	'relationship.related_person_id': 'drop',
	'person_tag.person_id': 'drop',
	'person_tag.tag_id': 'drop',
	'household_tag.household_id': 'drop',
	'household_tag.tag_id': 'drop',
	'group_member.group_id': 'drop',
	'group_member.person_id': 'drop',
	'group_attendance.group_id': 'drop',
	'group_attendance.person_id': 'drop',
	'envelope_assignment.giving_unit_id': 'drop',
	'pass_device.person_id': 'cascade',
	'pass_login.person_id': 'cascade',
	'assignment_notice.worker_person_id': 'cascade',
	'assignment_notice.person_id': 'cascade',
	'visit_link.worker_person_id': 'cascade',
	'visit_report.link_id': 'cascade',
	'visit_report.person_id': 'cascade',
	'person.follow_up_person_id': 'unlink',
	'person.follow_up_team_id': 'unlink',
	'visit.assigned_person_id': 'unlink',
	'visit.assigned_team_id': 'unlink',
	'visit_report.worker_person_id': 'unlink',
	'visit_report.visit_id': 'unlink',
	'ss_report.submitted_by_person_id': 'unlink',
	'ss_report.edited_by_person_id': 'unlink',
	'ss_report.pass_device_id': 'unlink',
	'service_count.entered_by_person_id': 'unlink',
	'service_count.edited_by_person_id': 'unlink',
	'service_count.pass_device_id': 'unlink',
	'pass_login.device_id': 'unlink',
	'letter_log.visit_id': 'unlink',
	'document.letter_log_id': 'unlink',
	'person.household_id': 'household',
	'group_member.user_id': 'user',
	'report.owner_user_id': 'user'
};

/** Columns that hold a user id without a foreign key: a real row there means the demo user did real work. */
export const USER_TEXT_REFS: [string, string][] = [
	['visit', 'created_by'],
	['group_attendance', 'recorded_by'],
	['giving_batch', 'opened_by'],
	['giving_batch', 'closed_by'],
	['giving_batch', 'second_counter_user_id'],
	['deposit', 'created_by'],
	['deposit', 'deposited_by'],
	['statement_run', 'created_by'],
	['pastoral_note', 'author_user_id'],
	['saved_list', 'owner_user_id'],
	['person_tag', 'added_by'],
	['household_tag', 'added_by'],
	['letter_batch', 'created_by'],
	['letter_log', 'created_by'],
	['document', 'uploaded_by'],
	['ss_report', 'submitted_by'],
	['ss_report', 'edited_by'],
	['service_count', 'entered_by'],
	['service_count', 'edited_by'],
	['visit_link', 'created_by'],
	['visit_report', 'reviewed_by'],
	['pass_device', 'created_by']
];
/** The same, in tables without the flag (any row counts), and in sign-in tables (rows of other users only). */
const USER_TEXT_REFS_OTHER: [string, string, string | null][] = [
	['import_run', 'user_id', null],
	['letter_template_version', 'created_by', null],
	['user_role', 'granted_by', 'user_id'],
	['password_reset_token', 'created_by', 'user_id']
];

/** A real container (an offering, a deposit, a statement run) with demo rows in it. */
const CONTAINERS: { child: string; col: string; container: string }[] = [
	{ child: 'contribution', col: 'batch_id', container: 'giving_batch' },
	{ child: 'contribution', col: 'deposit_id', container: 'deposit' },
	{ child: 'giving_batch', col: 'deposit_id', container: 'deposit' },
	{ child: 'statement', col: 'run_id', container: 'statement_run' }
];

/** Made by the seed but changed by hand since, so not marked: listed so the office decides. */
const CHANGED_TABLES = ['household', 'person', 'giving_unit', 'fund', 'group'];

const qi = (name: string) => `"${name.replace(/"/g, '""')}"`;

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

export type ChoiceValue = 'keep' | 'remove' | 'new_household';
interface StoredChoice {
	choice: ChoiceValue;
	/** The row the choice acts on: the demo row kept, or the real row removed (or moved). */
	table: string;
	key: string;
}

type Fk = {
	child: string;
	col: string;
	parent: string;
	del: string;
};

interface Pending {
	id: string;
	kind: 'link' | 'household' | 'mixed' | 'changed';
	child: string;
	childKey: string;
	col: string | null;
	parent: string;
	parentKey: string;
	options: { value: ChoiceValue; table: string; key: string }[];
}

interface Handled {
	outcome: 'drop' | 'cascade' | 'unlink' | 'move';
	child: string;
	childKey: string;
	col: string | null;
	parent: string;
	parentKey: string;
}

export interface Plan {
	doomed: Map<string, Set<string>>;
	kept: Map<string, Set<string>>;
	unlinks: { child: string; col: string; key: string }[];
	/** Real people to move out of a demo household, by that household. */
	moves: Map<string, string[]>;
	closedUsers: Set<string>;
	pending: Pending[];
	handled: Handled[];
	choices: Record<string, StoredChoice>;
	seededAt: string | null;
}

async function foreignKeys(q: Q): Promise<Fk[]> {
	const rows = (
		await q.execute<Fk>(sql`
		select c.relname as child, a.attname as col, p.relname as parent, k.confdeltype as del
		from pg_constraint k
		join pg_class c on c.oid = k.conrelid
		join pg_class p on p.oid = k.confrelid
		join pg_namespace n on n.oid = c.relnamespace
		join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
		where k.contype = 'f' and n.nspname = 'public' and array_length(k.conkey, 1) = 1
		order by 1, 2`)
	).rows;
	// Sign-in rows of a user (sessions, passwords, passkeys, tokens) go with it by the database's own cascade.
	return rows.filter((f) => ALL_TABLES[f.parent] && (f.del !== 'c' || POLICY[`${f.child}.${f.col}`]));
}

const keyOf = (table: string) => (ALL_TABLES[table] ?? t('', '')).key;

async function settingValue<T>(q: Q, key: string): Promise<T | null> {
	const [row] = (await q.execute<{ value: T }>(sql`select value from setting where key = ${key}`)).rows;
	return row?.value ?? null;
}

interface GoLiveState {
	choices?: Record<string, StoredChoice>;
	removed?: { at: string; by: string; counts: Record<string, number>; backup: string };
}

async function goLiveState(q: Q): Promise<GoLiveState> {
	return (await settingValue<GoLiveState>(q, 'go_live')) ?? {};
}

async function saveGoLiveState(q: Q, s: GoLiveState) {
	await q.execute(sql`insert into setting (key, value) values ('go_live', ${JSON.stringify(s)}::jsonb)
		on conflict (key) do update set value = excluded.value, updated_at = now()`);
}

/**
 * Works out what would be removed and what needs a choice. Reads only. With choices, a kept demo row
 * becomes real (so what points at it is no longer a conflict, and its own demo parents may be), and a
 * removed real row goes with the demo data (and what points at it may need a choice in turn).
 */
export async function computePlan(q: Q, choices: Record<string, StoredChoice> = {}): Promise<Plan> {
	const fks = await foreignKeys(q);
	const doomed = new Map<string, Set<string>>();
	const kept = new Map<string, Set<string>>();
	const set = (m: Map<string, Set<string>>, table: string) => {
		let s = m.get(table);
		if (!s) m.set(table, (s = new Set()));
		return s;
	};
	const isDoomed = (table: string, key: string) => doomed.get(table)?.has(key) ?? false;
	const isKept = (table: string, key: string) => kept.get(table)?.has(key) ?? false;
	const doom = (table: string, key: string) => {
		if (isKept(table, key) || isDoomed(table, key)) return false;
		set(doomed, table).add(key);
		return true;
	};

	// Choices first: kept demo rows, removed real rows, containers whose demo rows are kept.
	// A real container's choice is about its demo rows (kept below, or taken out), never the container itself.
	const mixed = (id: string) => id.startsWith('mixed:');
	for (const [id, c] of Object.entries(choices)) {
		if (c.choice === 'keep' && !mixed(id)) set(kept, c.table).add(c.key);
	}
	for (const [id, c] of Object.entries(choices)) {
		if (c.choice !== 'keep' || !mixed(id)) continue;
		for (const k of CONTAINERS.filter((x) => x.container === c.table)) {
			const rows = (await q.execute<{ k: string }>(sql`select ${sql.raw(keyOf(k.child))} as k from ${sql.raw(qi(k.child))} where demo and ${sql.raw(qi(k.col))}::text = ${c.key}`)).rows;
			for (const r of rows) set(kept, k.child).add(r.k);
		}
	}
	for (const table of Object.keys(DEMO_TABLES)) {
		const rows = (await q.execute<{ k: string }>(sql`select ${sql.raw(DEMO_TABLES[table].key)} as k from ${sql.raw(qi(table))} where demo`)).rows;
		for (const r of rows) doom(table, r.k);
	}
	for (const [id, c] of Object.entries(choices)) if (c.choice === 'remove' && !mixed(id)) doom(c.table, c.key);

	const pending: Pending[] = [];
	const handled: Handled[] = [];
	const unlinks: Plan['unlinks'] = [];
	const moves = new Map<string, string[]>();
	const closedUsers = new Set<string>();
	const seen = new Set<string>();

	for (let changed = true; changed; ) {
		changed = false;
		for (const fk of fks) {
			const parents = doomed.get(fk.parent);
			if (!parents?.size) continue;
			const rows = (
				await q.execute<{ k: string; p: string }>(sql`
				select ${sql.raw(keyOf(fk.child))} as k, ${sql.raw(qi(fk.col))}::text as p from ${sql.raw(qi(fk.child))}
				where ${sql.raw(qi(fk.col))}::text = any(${sql.param([...parents])}::text[])`)
			).rows;
			for (const r of rows) {
				if (isDoomed(fk.child, r.k) || !isDoomed(fk.parent, r.p)) continue;
				const id = `${fk.child}.${fk.col}:${r.k}`;
				const policy = POLICY[`${fk.child}.${fk.col}`] ?? 'choose';
				const note = { child: fk.child, childKey: r.k, col: fk.col, parent: fk.parent, parentKey: r.p };
				if (policy === 'drop' || policy === 'cascade') {
					if (doom(fk.child, r.k)) {
						handled.push({ outcome: policy, ...note });
						changed = true;
					}
				} else if (policy === 'user') {
					if (!closedUsers.has(r.p)) {
						closedUsers.add(r.p);
						doomed.get('user')?.delete(r.p);
						changed = true;
					}
				} else if (seen.has(id)) {
					continue;
				} else if (policy === 'unlink') {
					seen.add(id);
					unlinks.push({ child: fk.child, col: fk.col, key: r.k });
					handled.push({ outcome: 'unlink', ...note });
				} else if (policy === 'household' && choices[id]?.choice === 'new_household') {
					seen.add(id);
					const list = moves.get(r.p) ?? [];
					list.push(r.k);
					moves.set(r.p, list);
					handled.push({ outcome: 'move', ...note });
				} else {
					seen.add(id);
					pending.push({
						id,
						kind: policy === 'household' ? 'household' : 'link',
						...note,
						options: [
							...(policy === 'household' ? [{ value: 'new_household' as const, table: fk.child, key: r.k }] : []),
							{ value: 'keep', table: fk.parent, key: r.p },
							{ value: 'remove', table: fk.child, key: r.k }
						]
					});
				}
			}
		}
		// A visit link whose stops are all demo people goes too.
		const links = doomed.get('person');
		if (links?.size) {
			const rows = (await q.execute<{ k: string }>(sql`select id::text as k from visit_link where person_ids <@ ${sql.param([...links])}::uuid[] and cardinality(person_ids) > 0`)).rows;
			for (const r of rows) {
				if (doom('visit_link', r.k)) {
					handled.push({ outcome: 'cascade', child: 'visit_link', childKey: r.k, col: 'person_ids', parent: 'person', parentKey: '' });
					changed = true;
				}
			}
		}
		// A conflict resolved since (its row now goes, or its demo row is kept) drops out of the list.
		for (let i = pending.length - 1; i >= 0; i--) {
			const p = pending[i];
			if (isDoomed(p.child, p.childKey) || !isDoomed(p.parent, p.parentKey)) pending.splice(i, 1);
		}
	}

	// Demo users someone did real work with are closed instead of deleted (as Settings, Users does).
	const users = doomed.get('user');
	if (users?.size) {
		const ids = [...users];
		for (const [table, col] of USER_TEXT_REFS) {
			const rows = (await q.execute<{ k: string; u: string }>(sql`select ${sql.raw(keyOf(table))} as k, ${sql.raw(qi(col))} as u from ${sql.raw(qi(table))} where ${sql.raw(qi(col))} = any(${sql.param(ids)}::text[])`)).rows;
			for (const r of rows) if (!isDoomed(table, r.k)) closedUsers.add(r.u);
		}
		for (const [table, col, owner] of USER_TEXT_REFS_OTHER) {
			const ownerCheck = owner ? sql`and not (${sql.raw(qi(owner))} = any(${sql.param(ids)}::text[]))` : sql``;
			const rows = (await q.execute<{ u: string }>(sql`select distinct ${sql.raw(qi(col))} as u from ${sql.raw(qi(table))} where ${sql.raw(qi(col))} = any(${sql.param(ids)}::text[]) ${ownerCheck}`)).rows;
			for (const r of rows) closedUsers.add(r.u);
		}
		const visitWorkers = (await q.execute<{ k: string; u: string }>(sql`select v.id::text as k, w->>'userId' as u from visit v, jsonb_array_elements(v.workers) w where w->>'userId' = any(${sql.param(ids)}::text[])`)).rows;
		for (const r of visitWorkers) if (!isDoomed('visit', r.k)) closedUsers.add(r.u);
		for (const u of closedUsers) doomed.get('user')?.delete(u);
	}

	// Real offerings, deposits and statement runs with demo rows in them.
	for (const k of CONTAINERS) {
		const children = doomed.get(k.child);
		if (!children?.size) continue;
		const rows = (await q.execute<{ c: string }>(sql`select distinct ${sql.raw(qi(k.col))}::text as c from ${sql.raw(qi(k.child))} where ${sql.raw(keyOf(k.child))} = any(${sql.param([...children])}::text[]) and ${sql.raw(qi(k.col))} is not null`)).rows;
		for (const r of rows) {
			if (isDoomed(k.container, r.c)) continue;
			const id = `mixed:${k.container}:${r.c}`;
			if (choices[id]?.choice === 'remove' || pending.some((p) => p.id === id)) continue;
			pending.push({ id, kind: 'mixed', child: k.child, childKey: '', col: k.col, parent: k.container, parentKey: r.c, options: [{ value: 'keep', table: k.container, key: r.c }, { value: 'remove', table: k.container, key: r.c }] });
		}
	}

	// Rows the seed made that were changed by hand, so not marked: the office decides.
	const seed = await settingValue<{ at: string }>(q, 'demo_seed');
	if (seed?.at) {
		for (const table of CHANGED_TABLES) {
			const rows = (await q.execute<{ k: string }>(sql`select id::text as k from ${sql.raw(qi(table))} where created_at = ${seed.at}::timestamptz and not demo`)).rows;
			for (const r of rows) {
				if (isDoomed(table, r.k)) continue;
				const id = `changed:${table}:${r.k}`;
				if (choices[id]?.choice === 'keep') continue;
				pending.push({ id, kind: 'changed', child: table, childKey: r.k, col: null, parent: table, parentKey: r.k, options: [{ value: 'keep', table, key: r.k }, { value: 'remove', table, key: r.k }] });
			}
		}
	}

	return { doomed, kept, unlinks, moves, closedUsers, pending, handled, choices, seededAt: seed?.at ?? null };
}

// ---------------------------------------------------------------------------
// Describing rows for the page
// ---------------------------------------------------------------------------

interface Described {
	label: string;
	giving: boolean;
}

const fmtMoneyText = (c: number | string | null) => fmtMoney(Number(c ?? 0));

/** A short description of each row, by table. Giving rows say less to someone without giving.view. */
async function describe(q: Q, table: string, keys: string[], seesGiving: boolean): Promise<Map<string, Described>> {
	const out = new Map<string, Described>();
	if (!keys.length) return out;
	const info = ALL_TABLES[table];
	const giving = Boolean(info?.giving);
	const rows = async (query: ReturnType<typeof sql>) => (await q.execute<Record<string, string | null>>(query)).rows;
	const name = (r: Record<string, string | null>) => `${r.first ?? ''} ${r.last ?? ''}`.trim();
	let list: { k: string; label: string }[] = [];
	switch (table) {
		case 'person':
			list = (await rows(sql`select id::text as k, coalesce(preferred_name, first_name) as first, last_name as last from person where id::text = any(${sql.param(keys)}::text[])`)).map((r) => ({ k: r.k!, label: name(r) }));
			break;
		case 'household':
		case 'group':
		case 'tag':
		case 'user':
			list = (await rows(sql`select id::text as k, name from ${sql.raw(qi(table))} where id::text = any(${sql.param(keys)}::text[])`)).map((r) => ({ k: r.k!, label: r.name ?? '' }));
			break;
		case 'fund':
		case 'giving_unit':
			list = (await rows(sql`select id::text as k, name from ${sql.raw(qi(table))} where id::text = any(${sql.param(keys)}::text[])`)).map((r) => ({ k: r.k!, label: seesGiving ? r.name ?? '' : `a ${info.one}` }));
			break;
		case 'contribution':
			list = (await rows(sql`select c.id::text as k, c.gift_date::text as d, c.amount_cents as a, u.name as u from contribution c left join giving_unit u on u.id = c.giving_unit_id where c.id::text = any(${sql.param(keys)}::text[])`)).map((r) => ({
				k: r.k!,
				label: seesGiving ? `the gift of ${fmtMoneyText(r.a)} on ${fmtDate(r.d)}${r.u ? ` from ${r.u}` : ''}` : 'a gift'
			}));
			break;
		case 'visit':
			list = (await rows(sql`select v.id::text as k, v.visit_date::text as d, coalesce(p.preferred_name, p.first_name) as first, p.last_name as last from visit v left join person p on p.id = v.person_id where v.id::text = any(${sql.param(keys)}::text[])`)).map((r) => ({ k: r.k!, label: `the visit on ${fmtDate(r.d)}${r.last ? ` to ${name(r)}` : ''}` }));
			break;
		case 'membership_event':
			list = (await rows(sql`select id::text as k, type, event_date::text as d from membership_event where id::text = any(${sql.param(keys)}::text[])`)).map((r) => ({ k: r.k!, label: `the church book entry “${EVENT_LABEL[r.type ?? ''] ?? r.type}” on ${fmtDate(r.d)}` }));
			break;
		case 'spiritual_record':
			list = (await rows(sql`select id::text as k, type, event_date::text as d from spiritual_record where id::text = any(${sql.param(keys)}::text[])`)).map((r) => ({ k: r.k!, label: `the ${r.type === 'baptism' ? 'baptism' : 'salvation'} record${r.d ? ` dated ${fmtDate(r.d)}` : ''}` }));
			break;
		case 'letter_log':
			list = (await rows(sql`select id::text as k, created_at::date::text as d from letter_log where id::text = any(${sql.param(keys)}::text[])`)).map((r) => ({ k: r.k!, label: `the letter made ${fmtDate(r.d)}` }));
			break;
		case 'document':
			list = (await rows(sql`select id::text as k, title, visibility from document where id::text = any(${sql.param(keys)}::text[])`)).map((r) => ({ k: r.k!, label: r.visibility === 'pastor' ? 'a pastor only document' : `the document “${r.title}”` }));
			break;
		case 'ss_report':
			list = (await rows(sql`select r.id::text as k, r.report_date::text as d, g.name from ss_report r join "group" g on g.id = r.group_id where r.id::text = any(${sql.param(keys)}::text[])`)).map((r) => ({ k: r.k!, label: `the ${r.name} report for ${fmtDate(r.d)}` }));
			break;
		case 'giving_batch':
			list = (await rows(sql`select id::text as k, label, batch_date::text as d from giving_batch where id::text = any(${sql.param(keys)}::text[])`)).map((r) => ({ k: r.k!, label: seesGiving ? `the offering “${r.label}” of ${fmtDate(r.d)}` : 'an offering' }));
			break;
		case 'deposit':
			list = (await rows(sql`select id::text as k, deposit_date::text as d from deposit where id::text = any(${sql.param(keys)}::text[])`)).map((r) => ({ k: r.k!, label: seesGiving ? `the deposit of ${fmtDate(r.d)}` : 'a deposit' }));
			break;
		case 'statement_run':
			list = (await rows(sql`select id::text as k, year::text as y from statement_run where id::text = any(${sql.param(keys)}::text[])`)).map((r) => ({ k: r.k!, label: seesGiving ? `the ${r.y} statement run` : 'a statement run' }));
			break;
		default:
			list = keys.map((k) => ({ k, label: `a ${info?.one ?? table.replace(/_/g, ' ')}` }));
	}
	for (const r of list) out.set(r.k, { label: r.label, giving });
	for (const k of keys) if (!out.has(k)) out.set(k, { label: `a ${info?.one ?? table.replace(/_/g, ' ')}`, giving });
	return out;
}

// ---------------------------------------------------------------------------
// The dry run, as the page shows it
// ---------------------------------------------------------------------------

export interface DryRunConflict {
	id: string;
	kind: Pending['kind'];
	text: string;
	giving: boolean;
	options: { value: ChoiceValue; label: string }[];
	choice: ChoiceValue | null;
}

export interface DryRun {
	removed: GoLiveState['removed'] | null;
	counts: { table: string; label: string; count: number }[];
	total: number;
	conflicts: DryRunConflict[];
	handled: { text: string; outcome: Handled['outcome'] }[];
	handledMore: number;
	closedUsers: string[];
	blockers: string[];
	confirmText: string;
	ready: boolean;
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const HANDLED_SHOWN = 60;

export async function dryRun(actor: Actor | null): Promise<DryRun> {
	const a = requireAny(actor, 'admin.settings');
	const state = await goLiveState(db);
	const church = await getChurch();
	const confirmText = church.shortName || church.name;
	if (state.removed) return { removed: state.removed, counts: [], total: 0, conflicts: [], handled: [], handledMore: 0, closedUsers: [], blockers: [], confirmText, ready: false };
	const seesGiving = can(a, 'giving.view');
	const plan = await computePlan(db, state.choices ?? {});

	const counts = Object.entries(ALL_TABLES)
		.map(([table, info]) => {
			const n = plan.doomed.get(table)?.size ?? 0;
			return { table, label: n === 1 ? info.one : info.many, count: n };
		})
		.filter((c) => c.count > 0);
	const total = counts.reduce((n, c) => n + c.count, 0);

	// Descriptions for every row the conflicts and the first handled items name.
	const want = new Map<string, Set<string>>();
	const need = (table: string, key: string) => {
		if (!key) return;
		let s = want.get(table);
		if (!s) want.set(table, (s = new Set()));
		s.add(key);
	};
	for (const p of plan.pending) {
		need(p.parent, p.parentKey);
		if (p.childKey) need(p.child, p.childKey);
	}
	const shown = plan.handled.slice(0, HANDLED_SHOWN);
	for (const h of shown) {
		need(h.parent, h.parentKey);
		need(h.child, h.childKey);
	}
	for (const u of plan.closedUsers) need('user', u);
	const names = new Map<string, Map<string, Described>>();
	for (const [table, keys] of want) names.set(table, await describe(db, table, [...keys], seesGiving));
	const d = (table: string, key: string) => names.get(table)?.get(key) ?? { label: `a ${ALL_TABLES[table]?.one ?? table}`, giving: Boolean(ALL_TABLES[table]?.giving) };

	const conflicts: DryRunConflict[] = plan.pending.map((p) => {
		const parent = d(p.parent, p.parentKey);
		const child = p.childKey ? d(p.child, p.childKey) : null;
		const giving = parent.giving || Boolean(child?.giving);
		const pk = ALL_TABLES[p.parent]?.one ?? p.parent;
		let text: string;
		let labels: Record<ChoiceValue, string>;
		if (p.kind === 'household') {
			text = `${sentence(child!.label)} is a real person in the demo household “${parent.label}”.`;
			labels = { new_household: `Move ${child!.label} to a new household of their own`, keep: `Keep “${parent.label}” (it becomes real)`, remove: `Remove ${child!.label} too` };
		} else if (p.kind === 'mixed') {
			text = `${sentence(parent.label)} is real but holds demo ${ALL_TABLES[p.child]?.many ?? p.child}.`;
			labels = { keep: `Keep its demo ${ALL_TABLES[p.child]?.many ?? p.child} (they become real)`, remove: `Take the demo ${ALL_TABLES[p.child]?.many ?? p.child} out of it`, new_household: '' };
		} else if (p.kind === 'changed') {
			text = `${sentence(parent.label)} came with the demo, but someone changed it by hand since, so it was kept.`;
			labels = { keep: 'Keep it (it is real now)', remove: 'Remove it with the demo data', new_household: '' };
		} else {
			text = `${sentence(child!.label)} is real, and belongs to the demo ${pk} ${parent.label.startsWith('a ') || parent.label.startsWith('the ') ? parent.label.replace(/^(a|the) /, '') : `“${parent.label}”`}.`;
			labels = { keep: `Keep the demo ${pk} (it becomes real)`, remove: `Remove ${child!.label} too`, new_household: '' };
		}
		const chosen = plan.choices[p.id]?.choice ?? null;
		return { id: p.id, kind: p.kind, text, giving, options: p.options.map((o) => ({ value: o.value, label: labels[o.value] })), choice: chosen && p.options.some((o) => o.value === chosen) ? chosen : null };
	});

	const handled = shown.map((h) => {
		const parent = h.parentKey ? d(h.parent, h.parentKey) : { label: 'demo people', giving: false };
		const child = d(h.child, h.childKey);
		const what = ALL_TABLES[h.child]?.one ?? h.child;
		const text =
			h.outcome === 'unlink'
				? `${sentence(child.label)} is kept; its link to ${parent.label} (demo) is cleared.`
				: h.outcome === 'move'
					? `${sentence(child.label)} moves to a new household of their own, out of “${parent.label}”.`
					: `A real ${what} goes with ${parent.label} (demo), since it only belongs to it.`;
		return { text, outcome: h.outcome };
	});

	const closedUsers = [...plan.closedUsers].map((u) => d('user', u).label);
	const blockers: string[] = [];
	if (plan.doomed.get('user')?.has(a.userId) || plan.closedUsers.has(a.userId)) blockers.push('You are signed in with a demo account, which this removes. Sign in as a real administrator to remove the demo data.');
	if (total > 0 && !(await realAdministratorLeft(db, plan))) blockers.push('No real administrator would be left. Add a user for yourself on Settings, Users, with the Administrator role, first.');
	return {
		removed: null,
		counts,
		total,
		conflicts,
		handled,
		handledMore: Math.max(0, plan.handled.length - HANDLED_SHOWN),
		closedUsers,
		blockers,
		confirmText,
		ready: total > 0 && blockers.length === 0 && conflicts.every((c) => c.choice)
	};
}

/** An active user, not demo, who can manage users, stays after the removal. */
async function realAdministratorLeft(q: Q, plan: Plan) {
	const gone = [...(plan.doomed.get('user') ?? []), ...plan.closedUsers];
	const [r] = (await q.execute<{ n: number }>(sql`
		select count(distinct u.id)::int as n from "user" u join user_role ur on ur.user_id = u.id join role r on r.id = ur.role_id
		where u.active and u.deleted_at is null and 'admin.users' = any(r.permissions) and not (u.id = any(${sql.param(gone)}::text[]))`)).rows;
	return r.n > 0;
}

// ---------------------------------------------------------------------------
// Choices
// ---------------------------------------------------------------------------

const choicesInput = z.object({
	reset: z.boolean().optional(),
	choices: z.array(z.object({ id: z.string().min(1).max(200), choice: z.enum(['keep', 'remove', 'new_household']) })).max(5000).default([])
});

/** Records choices for conflicts in the current dry run (each checked against it), or starts over. */
export async function saveChoices(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const data = choicesInput.parse(input);
	const state = await goLiveState(db);
	if (state.removed) error(409, 'The demo data has already been removed.');
	const choices: Record<string, StoredChoice> = data.reset ? {} : { ...(state.choices ?? {}) };
	if (data.choices.length) {
		const plan = await computePlan(db, choices);
		for (const c of data.choices) {
			const p = plan.pending.find((x) => x.id === c.id);
			const opt = p?.options.find((o) => o.value === c.choice);
			if (!p || !opt) error(409, 'That choice is out of date. Reload the page and choose again.');
			choices[c.id] = { choice: c.choice, table: opt.table, key: opt.key };
		}
	}
	await db.transaction(async (tx) => {
		await saveGoLiveState(tx, { ...state, choices });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'go_live', meta: data.reset ? { reset: true } : { choices: data.choices } });
	});
	return { ok: true };
}

// ---------------------------------------------------------------------------
// The removal
// ---------------------------------------------------------------------------

const removeInput = z.object({ confirm: z.string().max(200) });

/** Tables in an order where every table comes after the tables it points at (delete in reverse). */
function dependencyOrder(tables: string[], fks: { child: string; parent: string }[]) {
	const out: string[] = [];
	const seen = new Set<string>();
	const visit = (tb: string) => {
		if (seen.has(tb)) return;
		seen.add(tb);
		for (const f of fks) if (f.child === tb && f.parent !== tb && tables.includes(f.parent)) visit(f.parent);
		out.push(tb);
	};
	for (const tb of [...tables].sort()) visit(tb);
	return out;
}

/**
 * Removes the demo data: checks the typed short name, takes a fresh backup (and stops if it fails),
 * then applies the choices and deletes every demo row in one transaction, and afterwards deletes their
 * stored files. Running it again finds nothing.
 */
export async function removeDemo(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const { confirm } = removeInput.parse(input);
	const before = await dryRun(a);
	if (before.removed) error(409, 'The demo data has already been removed.');
	if (before.total === 0) error(409, 'There is no demo data to remove.');
	if (before.blockers.length) error(409, before.blockers[0]);
	if (!before.conflicts.every((c) => c.choice)) error(409, 'Choose what happens to every real record that touches demo data first.');
	if (confirm.trim().toLowerCase() !== before.confirmText.trim().toLowerCase()) error(400, `Type “${before.confirmText}” to confirm.`);

	const { createBackup } = await import('./backup');
	let backup: string;
	try {
		backup = (await createBackup('pre-go-live', a)).name;
	} catch (e) {
		console.error('[go-live] backup failed:', (e as Error).message);
		error(500, 'The backup failed, so nothing was removed. Check Settings, Backups and try again.');
	}

	const files: { photos: string[]; documents: string[] } = { photos: [], documents: [] };
	const result = await db.transaction(async (tx) => {
		const state = await goLiveState(tx);
		const plan = await computePlan(tx, state.choices ?? {});
		if (plan.pending.length) error(409, 'Something changed since the dry run. Look over the choices again.');
		const fks = await foreignKeys(tx);
		const any = (table: string) => [...(plan.doomed.get(table) ?? [])];

		// Kept demo rows become real.
		for (const [table, keys] of plan.kept) {
			if (!DEMO_TABLES[table] || !keys.size) continue;
			await tx.execute(sql`update ${sql.raw(qi(table))} set demo = false where demo and ${sql.raw(DEMO_TABLES[table].key)} = any(${sql.param([...keys])}::text[])`);
		}
		// Real people moved out of a demo household: one new household per old one.
		let movedPeople = 0;
		for (const [, people] of plan.moves) {
			const [first] = (await tx.execute<{ last_name: string }>(sql`select last_name from person where id = ${people[0]}::uuid`)).rows;
			const [h] = (await tx.execute<{ id: string }>(sql`insert into household (name) values (${`${first?.last_name ?? 'New'} household`}) returning id`)).rows;
			for (const [i, p] of people.entries()) {
				const role = i === 0 ? 'head' : null;
				await tx.execute(sql`update person set household_id = ${h.id}::uuid, household_role = coalesce(${role}, household_role), updated_at = now() where id = ${p}::uuid`);
				await tx.execute(sql`insert into household_history (person_id, household_id, role, start_date) select id, ${h.id}::uuid, household_role, current_date from person where id = ${p}::uuid`);
				movedPeople++;
			}
		}
		// Real rows kept with their link to a demo row cleared.
		for (const u of plan.unlinks) {
			await tx.execute(sql`update ${sql.raw(qi(u.child))} set ${sql.raw(qi(u.col))} = null where ${sql.raw(keyOf(u.child))} = ${u.key}`);
		}
		const people = any('person');
		const users = any('user');
		if (people.length) {
			await tx.execute(sql`update "user" set person_id = null where person_id::text = any(${sql.param(people)}::text[])`);
			// Workers on real visits keep their name, without the id of a demo person or user.
			await tx.execute(sql`update visit set workers = (
				select coalesce(jsonb_agg(case when w->>'personId' = any(${sql.param(people)}::text[]) or w->>'userId' = any(${sql.param(users)}::text[]) then w - 'personId' - 'userId' else w end), '[]'::jsonb)
				from jsonb_array_elements(workers) w)
				where exists (select 1 from jsonb_array_elements(workers) w where w->>'personId' = any(${sql.param(people)}::text[]) or w->>'userId' = any(${sql.param(users)}::text[]))`);
			for (const table of ['visit_link', 'letter_batch', 'letter_log']) {
				await tx.execute(sql`update ${sql.raw(qi(table))} set person_ids = array(select x from unnest(person_ids) x where not (x::text = any(${sql.param(people)}::text[]))) where person_ids && ${sql.param(people)}::uuid[]`);
			}
		}
		const spiritual = any('spiritual_record');
		if (spiritual.length) await tx.execute(sql`update visit set salvation_record_id = null where salvation_record_id::text = any(${sql.param(spiritual)}::text[])`);

		// Demo users someone did real work with: closed the way Settings, Users deletes them.
		const { revokeAllForUser } = await import('../mcp/tokens');
		for (const u of plan.closedUsers) {
			await revokeAllForUser(tx, u);
			for (const table of ['session', 'account', 'two_factor', 'passkey', 'password_reset_token', 'user_role']) {
				await tx.execute(sql`delete from ${sql.raw(qi(table))} where user_id = ${u}`);
			}
			await tx.execute(sql`update "user" set demo = false, deleted_at = now(), active = false, deleted_email = email, email = 'deleted-' || id || '@deleted.invalid', person_id = null, two_factor_enabled = false, google_allowed = false, image = null, updated_at = now() where id = ${u}`);
		}

		// Stored files of the rows that go, deleted once the transaction commits.
		if (people.length) files.photos.push(...(await tx.execute<{ k: string }>(sql`select photo_key as k from person where photo_key is not null and id::text = any(${sql.param(people)}::text[])`)).rows.map((r) => r.k));
		const households = any('household');
		if (households.length) files.photos.push(...(await tx.execute<{ k: string }>(sql`select photo_key as k from household where photo_key is not null and id::text = any(${sql.param(households)}::text[])`)).rows.map((r) => r.k));
		const documents = any('document');
		if (documents.length) files.documents.push(...(await tx.execute<{ k: string }>(sql`select storage_key as k from document where id::text = any(${sql.param(documents)}::text[])`)).rows.map((r) => r.k));

		// Delete, children first.
		const tables = [...plan.doomed.keys()].filter((tb) => plan.doomed.get(tb)!.size);
		const order = dependencyOrder(Object.keys(ALL_TABLES), fks).filter((tb) => tables.includes(tb)).reverse();
		const counts: Record<string, number> = {};
		for (const table of order) {
			const keys = any(table);
			const r = await tx.execute(sql`delete from ${sql.raw(qi(table))} where ${sql.raw(keyOf(table))} = any(${sql.param(keys)}::text[])`);
			counts[table] = r.rowCount ?? keys.length;
		}
		const { requireAnAdministrator } = await import('./users');
		await requireAnAdministrator(tx);

		// Kept and moved rows are real now, so a later visit finds nothing; the seed's time goes with the demo.
		await tx.execute(sql`delete from setting where key = 'demo_seed'`);
		const removed = { at: new Date().toISOString(), by: a.name, counts, backup };
		await saveGoLiveState(tx, { removed });
		await audit(tx, a, {
			action: 'delete',
			entity: 'demo',
			entityId: 'removed',
			meta: { counts, backup, kept: Object.fromEntries([...plan.kept].map(([tb, s]) => [tb, s.size])), unlinked: plan.unlinks.length, moved: movedPeople, closedUsers: plan.closedUsers.size, files: files.photos.length + files.documents.length }
		});
		return removed;
	});

	// Files last: a failure here leaves an orphan file, never a record without its file.
	const { removeFiles } = await import('./photos');
	const { storage } = await import('../storage');
	for (const k of files.photos) await removeFiles(k).catch((e) => console.error('[go-live] photo not deleted:', (e as Error).message));
	for (const k of files.documents) await storage().remove(k).catch((e) => console.error('[go-live] document not deleted:', (e as Error).message));
	const { clearNavCounts } = await import('./navCounts');
	clearNavCounts(a.userId);
	return result;
}

/** Demo rows still in the database (for the checklist and the badge). */
export async function demoRowCount(q: Q = db) {
	const parts = Object.keys(DEMO_TABLES).map((table) => `(select count(*) from ${qi(table)} where demo)`);
	const [r] = (await q.execute<{ n: number }>(sql.raw(`select (${parts.join(' + ')})::int as n`))).rows;
	return r.n;
}

export async function removedInfo() {
	return (await goLiveState(db)).removed ?? null;
}
