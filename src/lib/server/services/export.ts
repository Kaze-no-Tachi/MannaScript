/**
 * Full export: a zip with one CSV per table the user may read, plus photos.
 * Giving tables only with a giving permission; spiritual records only with that permission;
 * pastoral notes, passwords, sessions and two-factor secrets never.
 */
import { sql } from 'drizzle-orm';
import { ZipArchive } from 'archiver';
import { stringify } from 'csv-stringify/sync';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { db } from '../db';
import { audit, GIVING_ENTITIES } from '../audit';
import { can, requireAny, type Actor } from '../actor';
import { config } from '../config';

interface TableSpec {
	file: string;
	query: ReturnType<typeof sql>;
}

export function exportPlan(actor: Actor) {
	const t: TableSpec[] = [];
	if (can(actor, 'people.view')) {
		t.push(
			{ file: 'households.csv', query: sql`select * from household order by name` },
			{ file: 'people.csv', query: sql`select * from person order by last_name, first_name` },
			{ file: 'household_history.csv', query: sql`select * from household_history order by person_id, start_date` },
			{ file: 'relationships.csv', query: sql`select * from relationship order by created_at` },
			{ file: 'membership_events.csv', query: sql`select * from membership_event order by person_id, event_date` },
			{ file: 'custom_fields.csv', query: sql`select * from custom_field order by sort_order, label` },
			{ file: 'saved_lists.csv', query: sql`select id, name, filters, shared, created_at from saved_list order by name` }
		);
	}
	if (can(actor, 'spiritual.view')) t.push({ file: 'spiritual_records.csv', query: sql`select * from spiritual_record order by person_id, event_date` });
	if (can(actor, 'giving.view')) {
		t.push(
			{ file: 'giving_units.csv', query: sql`select * from giving_unit order by name` },
			{ file: 'envelope_assignments.csv', query: sql`select * from envelope_assignment order by giving_unit_id, start_date` },
			{ file: 'funds.csv', query: sql`select * from fund order by sort_order, name` },
			{ file: 'contributions.csv', query: sql`select * from contribution order by gift_date, id` },
			{ file: 'giving_batches.csv', query: sql`select * from giving_batch order by batch_date, created_at` },
			{ file: 'faith_promises.csv', query: sql`select * from faith_promise order by year, giving_unit_id` },
			{ file: 'statement_runs.csv', query: sql`select id, year, period_start, period_end, statement_count, created_by, created_at, email_started_at, email_finished_at from statement_run order by created_at` },
			{ file: 'statements.csv', query: sql`select id, run_id, giving_unit_id, name, email, total_cents, emailed_at, email_error, data from statement order by run_id, name` }
		);
	}
	if (can(actor, 'admin.users')) {
		t.push(
			{ file: 'users.csv', query: sql`select u.id, u.name, u.email, u.active, u.two_factor_enabled, u.person_id, u.created_at,
				(select string_agg(r.key, ';') from user_role ur join role r on r.id = ur.role_id where ur.user_id = u.id) as roles
				from "user" u order by u.name` },
			{ file: 'roles.csv', query: sql`select key, name, description, builtin, cloned_from, permissions, idle_timeout_minutes from role order by name` }
		);
	}
	if (can(actor, 'audit.view')) {
		const hidden = ['pastoral_note', ...(can(actor, 'giving.view') ? [] : GIVING_ENTITIES), ...(can(actor, 'spiritual.view') ? [] : ['spiritual_record'])];
		t.push({ file: 'audit_log.csv', query: sql`select * from audit_log where entity not in (${sql.join(hidden.map((h) => sql`${h}`), sql`, `)}) order by id` });
	}
	return t;
}

function cell(v: unknown) {
	if (v === null || v === undefined) return '';
	if (v instanceof Date) return v.toISOString();
	if (Array.isArray(v) || typeof v === 'object') return JSON.stringify(v);
	return String(v);
}

export async function exportZip(actor: Actor | null): Promise<{ stream: ReadableStream; fileName: string }> {
	const a = requireAny(actor, 'people.view', 'giving.view', 'admin.settings');
	const plan = exportPlan(a);
	const archive = new ZipArchive({ zlib: { level: 6 } });
	const files: string[] = [];
	for (const t of plan) {
		const res = await db.execute<Record<string, unknown>>(t.query);
		const cols = res.fields.map((f) => f.name);
		const body = stringify([cols, ...res.rows.map((r) => cols.map((c) => cell(r[c])))]);
		archive.append(body, { name: t.file });
		files.push(t.file);
	}
	let photos = 0;
	if (can(a, 'people.view')) {
		try {
			for (const f of await readdir(config.photosDir)) {
				if (!f.endsWith('.jpg') || f.endsWith('_t.jpg')) continue;
				archive.file(path.join(config.photosDir, f), { name: `photos/${f}` });
				photos++;
			}
		} catch {
			/* no photos yet */
		}
	}
	archive.append(
		`MannaScript export\nCreated ${new Date().toISOString()} by ${a.name}\n\nFiles: ${files.join(', ')}\nPhotos: ${photos} (named by the photo_key column in people.csv and households.csv)\n\nWhat you can see decides what is in this file. Pastoral notes are never exported.\n`,
		{ name: 'README.txt' }
	);
	void archive.finalize();
	await audit(db, a, { action: 'export', entity: 'export', meta: { files, photos } });
	const d = new Date();
	return {
		stream: Readable.toWeb(archive) as unknown as ReadableStream,
		fileName: `mannascript-export-${d.toISOString().slice(0, 10)}.zip`
	};
}
