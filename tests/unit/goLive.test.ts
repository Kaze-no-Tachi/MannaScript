/**
 * Go live: the removal's tables and policies stay in step with the schema, and the checklist knows the
 * demo church's details. (The removal itself, the migration and each conflict run against a database in
 * tests/integration/go-live.test.ts.)
 */
import { describe, it, expect } from 'vitest';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import * as schema from '../../src/lib/server/db/schema';
import { DEMO_TABLES, POLICY, USER_TEXT_REFS } from '../../src/lib/server/services/goLive';
import { demoChurchDetails } from '../../src/lib/server/services/readiness';

const tables = (Object.values(schema) as unknown[]).filter((v) => v instanceof PgTable).map((tb) => getTableConfig(tb as PgTable));
const columns = new Map(tables.map((c) => [c.name, new Set(c.columns.map((col) => col.name))]));
/** Column names as the database has them (the schema is written in camelCase, stored in snake_case). */
const snake = (s: string) => s.replace(/[A-Z]/g, (m) => '_' + m.toLowerCase());
const has = (table: string, col: string) => [...(columns.get(table) ?? [])].some((c) => snake(c) === col);

describe('the demo flag', () => {
	it('is on every table the removal reads, and every flagged table is removed', () => {
		const flagged = tables.filter((c) => c.columns.some((col) => col.name === 'demo')).map((c) => c.name).sort();
		expect(Object.keys(DEMO_TABLES).sort()).toEqual(flagged);
	});

	it('names only real tables and columns in its policies', () => {
		for (const key of Object.keys(POLICY)) {
			const [table, col] = key.split('.');
			expect(has(table, col), key).toBe(true);
		}
		for (const [table, col] of USER_TEXT_REFS) expect(has(table, col), `${table}.${col}`).toBe(true);
	});

	it('every foreign key from a flagged table to a flagged table has a policy or needs a choice', () => {
		// Not a rule to enforce (an unlisted key needs a choice, the safe default): this lists the ones that
		// need a choice, so a new one is noticed in review.
		const choose: string[] = [];
		for (const c of tables) {
			for (const fk of c.foreignKeys) {
				const ref = fk.reference();
				const parent = getTableConfig(ref.foreignTable).name;
				if (!(c.name in DEMO_TABLES) || !(parent in DEMO_TABLES) || ref.columns.length !== 1) continue;
				const key = `${c.name}.${snake(ref.columns[0].name)}`;
				if (!POLICY[key]) choose.push(key);
			}
		}
		expect(choose.sort()).toEqual([
			'contribution.batch_id',
			'contribution.deposit_id',
			'contribution.fund_id',
			'contribution.giving_unit_id',
			'document.household_id',
			'document.person_id',
			'faith_promise.giving_unit_id',
			'giving_batch.deposit_id',
			'giving_unit.household_id',
			'giving_unit.person_id',
			'letter_log.batch_id',
			'letter_log.household_id',
			'letter_log.person_id',
			'membership_event.person_id',
			'pastoral_note.person_id',
			'spiritual_record.person_id',
			'ss_report.group_id',
			'statement.giving_unit_id',
			'statement.run_id',
			'statement_run.giving_unit_id',
			'visit.household_id',
			'visit.person_id'
		]);
	});
});

describe('church details', () => {
	it("recognizes the demo church's details and not a real church's", () => {
		expect(demoChurchDetails({ name: 'Example Baptist Church', address: '', phone: '', pastorName: '' })).toBe(true);
		expect(demoChurchDetails({ name: 'Maranatha Baptist Church', address: '100 Sample Street', phone: '', pastorName: '' })).toBe(true);
		expect(demoChurchDetails({ name: 'Maranatha Baptist Church', address: '', phone: '(812) 555-0100', pastorName: '' })).toBe(true);
		expect(demoChurchDetails({ name: 'Maranatha Baptist Church', address: '1 Church Street', phone: '(812) 555-2020', pastorName: 'Bro. Example Pastor' })).toBe(true);
		expect(demoChurchDetails({ name: 'Maranatha Baptist Church', address: '1 Church Street', phone: '(812) 853-2020', pastorName: 'Bro. John Smith' })).toBe(false);
	});
});
