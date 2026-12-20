/**
 * Custom reports (reports.md part 2): relative dates that move with time, the field whitelist, columns
 * dropped per viewer on a stored report, and mailing labels that fit 30 to an Avery 5160 sheet.
 */
import { describe, it, expect } from 'vitest';
import { effectiveRange, fieldColumn, reportDefinitionSchema } from '../../src/lib/server/reports/custom';
import { forViewer } from '../../src/lib/server/reports/output';
import { AVERY_5160, LABELS_PER_SHEET, familyName, labelSheets } from '../../src/lib/labels';
import { builtinPermissions, type Permission } from '../../src/lib/permissions';
import type { Actor } from '../../src/lib/server/actor';
import type { ReportResult } from '../../src/lib/reports';

const actorWith = (perms: Permission[]) => ({ userId: 'u', name: 'Test', perms: new Set(perms), roleKeys: [], needsTwoFactorSetup: false }) as unknown as Actor;

describe('relative dates in a report’s filters', () => {
	it('"This year" saved once covers whatever year it is run in', () => {
		const f = { date: { field: 'giftDate', preset: 'this_year' as const } };
		expect(effectiveRange(f, '2026-12-20')).toEqual({ preset: 'this_year', from: '2026-01-01', to: '2026-12-31' });
		expect(effectiveRange(f, '2027-02-01')).toEqual({ preset: 'this_year', from: '2027-01-01', to: '2027-12-31' });
		expect(effectiveRange({ date: { field: 'visitDate', preset: 'last_90_days' } }, '2026-03-31')).toMatchObject({ from: '2026-01-01', to: '2026-03-31' });
	});
	it('takes a range asked for at run time instead, and none without a date filter', () => {
		const asked = { preset: 'custom' as const, from: '2025-01-01', to: '2025-06-30' };
		expect(effectiveRange({ date: { field: 'giftDate', preset: 'this_year' } }, '2026-12-20', asked)).toEqual(asked);
		expect(effectiveRange({}, '2026-12-20', asked)).toBeNull();
	});
});

describe('the field whitelist', () => {
	const base = { name: 'Test', subject: 'people', filters: {}, columns: ['name'] };
	it('accepts known fields and custom fields for People', () => {
		expect(reportDefinitionSchema.safeParse({ ...base, columns: ['name', 'birthDate', 'custom:shirt_size'], groupBy: 'household', sort: { key: 'birthDate', dir: 'desc' } }).success).toBe(true);
		expect(reportDefinitionSchema.safeParse({ ...base, filters: { date: { field: 'receivedDate', preset: 'last_year' }, missing: ['birthDate'] } }).success).toBe(true);
	});
	it('refuses anything else: unknown columns, SQL in a key, a date or group the subject lacks, a sort off the columns, unknown filters', () => {
		const bad = [
			{ ...base, columns: ['name', 'password'] },
			{ ...base, columns: ['name; drop table person'] },
			{ ...base, columns: ['custom:x"; drop'] },
			{ ...base, subject: 'gifts', columns: ['custom:shirt_size'] },
			{ ...base, groupBy: 'email' },
			{ ...base, sort: { key: 'email', dir: 'asc' } },
			{ ...base, filters: { date: { field: 'giftDate', preset: 'this_year' } } },
			{ ...base, filters: { sql: 'true' } },
			{ ...base, subject: 'notes' }
		];
		for (const d of bad) expect(reportDefinitionSchema.safeParse(d).success, JSON.stringify(d)).toBe(false);
		expect(fieldColumn('people', 'password')).toBeNull();
	});
});

describe('a stored report, run by different people', () => {
	const stored = reportDefinitionSchema.parse({ name: 'Members and envelopes', subject: 'people', filters: { status: 'members' }, columns: ['name', 'envelope', 'baptized', 'mobilePhone'] });
	const result = (): ReportResult => ({
		id: 'r1',
		title: stored.name,
		range: null,
		columns: stored.columns.map((k) => fieldColumn(stored.subject, k)!),
		rows: [{ name: 'Ann Demoford', envelope: '114', baptized: 'Baptized here', mobilePhone: '555-0100', personHref: '/members/1' }],
		giving: true
	});
	it('drops giving columns for a deacon, and spiritual ones for a role without spiritual.view', () => {
		const deacon = forViewer(actorWith(builtinPermissions('deacon')), result());
		expect(deacon.columns.map((c) => c.key)).toEqual(['name', 'baptized', 'mobilePhone']);
		expect(deacon.rows[0]).not.toHaveProperty('envelope');
		expect(deacon.hidden?.reason).toBe("1 column is hidden because you can't see giving.");
		const treasurer = forViewer(actorWith(builtinPermissions('treasurer')), result());
		expect(treasurer.columns.map((c) => c.key)).toEqual(['name', 'envelope', 'mobilePhone']);
		const pastor = forViewer(actorWith(builtinPermissions('pastor')), result());
		expect(pastor.columns).toHaveLength(4);
		expect(pastor.hidden).toBeUndefined();
	});
});

describe('mailing labels', () => {
	it('fit 30 to a US letter sheet on Avery 5160', () => {
		const L = AVERY_5160;
		expect(LABELS_PER_SHEET).toBe(30);
		expect(L.marginLeft * 2 + L.columns * L.labelWidth + (L.columns - 1) * L.gutter).toBeCloseTo(L.pageWidth, 5);
		expect(L.marginTop * 2 + L.rows * L.labelHeight).toBeCloseTo(L.pageHeight, 5);
		const sheets = labelSheets(Array.from({ length: 61 }, (_, i) => i));
		expect(sheets.map((s) => s.length)).toEqual([30, 30, 1]);
		expect(labelSheets([])).toEqual([]);
	});
	it('names a household "The Demoford Family"', () => {
		expect(familyName('Demoford household', null)).toBe('The Demoford Family');
		expect(familyName('Demoford household', 'Sampleton')).toBe('The Sampleton Family');
		expect(familyName('The Exampleton Family', null)).toBe('The Exampleton Family');
	});
});
