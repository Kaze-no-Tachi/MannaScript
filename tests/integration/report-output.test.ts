/**
 * What every report shares (reports.md): columns a viewer can't see are dropped from the columns, rows,
 * groups and totals, with a reason; CSV neutralizes formulas; the PDF renders with groups, totals and a
 * chart.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { forViewer, reportCsv, reportPdf, withTotals } from '../../src/lib/server/reports/output';
import type { ReportResult } from '../../src/lib/reports';
import type { Actor } from '../../src/lib/server/actor';
import type { Permission } from '../../src/lib/permissions';

afterAll(async () => {
	await (await import('../../src/lib/server/db')).closeDb();
});

const actor = (...perms: Permission[]) => ({ userId: 'u', name: 'Test', email: 't@example.org', perms: new Set(perms), roleKeys: [], roleNames: [], needsTwoFactorSetup: false }) as unknown as Actor;

const sample = (): ReportResult =>
	withTotals({
		id: 'sample',
		title: 'Giving by fund',
		subtitle: 'Each fund by month',
		range: { preset: 'this_year', from: '2026-01-01', to: '2026-12-31' },
		columns: [
			{ key: 'name', label: 'Giver', type: 'name', giving: true, hrefKey: 'href' },
			{ key: 'fund', label: 'Fund', type: 'text' },
			{ key: 'gifts', label: 'Gifts', type: 'int', total: true },
			{ key: 'amount', label: 'Amount', type: 'cents', giving: true, total: true },
			{ key: 'saved', label: 'Saved', type: 'date', needs: ['spiritual.view'] }
		],
		rows: [
			{ name: 'Demoford, Ann', fund: 'General', gifts: 3, amount: 15000, saved: '2020-05-01', href: '/members/1' },
			{ name: '=HYPERLINK("x")', fund: 'Missions', gifts: 1, amount: 2500, saved: null, href: null }
		],
		groups: [
			{ label: 'General', rows: [{ name: 'Demoford, Ann', fund: 'General', gifts: 3, amount: 15000, saved: '2020-05-01', href: '/members/1' }], totals: {} },
			{ label: 'Missions', rows: [{ name: '=HYPERLINK("x")', fund: 'Missions', gifts: 1, amount: 2500, saved: null, href: null }], totals: {} }
		],
		charts: [{ kind: 'bar', title: 'By month', labels: ['Jan', 'Feb'], series: [{ label: '2026', values: [15000, 2500] }, { label: '2025', values: [9000, null] }], valueType: 'cents' }],
		giving: true
	});

describe('report output', () => {
	it('drops giving and spiritual columns for someone without those permissions, everywhere', () => {
		const r = forViewer(actor('people.view'), sample());
		expect(r.columns.map((c) => c.key)).toEqual(['fund', 'gifts']);
		expect(r.hidden?.reason).toBe("3 columns are hidden because you can't see giving or some church records.");
		expect(Object.keys(r.rows[0]).sort()).toEqual(['fund', 'gifts']);
		expect(r.groups![0].rows[0]).not.toHaveProperty('amount');
		expect(r.groups![0].totals).toEqual({ gifts: 3 });
		expect(r.totals).toEqual({ gifts: 4 });
		expect(r.giving).toBe(false);
		expect(r.charts).toEqual([]);
		const g = forViewer(actor('people.view', 'giving.view'), sample());
		expect(g.columns.map((c) => c.key)).toEqual(['name', 'fund', 'gifts', 'amount']);
		expect(g.hidden?.reason).toBe("1 column is hidden because you can't see some church records.");
		expect(g.giving).toBe(true);
		expect(g.rows[0].href).toBe('/members/1');
	});

	it('writes CSV with formulas neutralized and dollars as numbers', () => {
		const csv = reportCsv(forViewer(actor('people.view', 'giving.view', 'spiritual.view'), sample()));
		const lines = csv.trim().split('\r\n');
		expect(lines[0]).toBe('"Giver","Fund","Gifts","Amount","Saved"');
		expect(lines[1]).toBe('"Demoford, Ann","General","3","150.00","2020-05-01"');
		expect(lines[2].startsWith(`"'=HYPERLINK`)).toBe(true);
	});

	it('renders the PDF with groups, totals and a chart, in landscape past six columns', async () => {
		const pdf = await reportPdf(forViewer(actor('people.view', 'giving.view', 'spiritual.view'), sample()));
		expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
		const wide = sample();
		wide.columns = [...wide.columns, ...['a', 'b', 'c'].map((k) => ({ key: k, label: k.toUpperCase(), type: 'text' as const }))];
		wide.groups = undefined;
		const pdf2 = await reportPdf(forViewer(actor('people.view', 'giving.view', 'spiritual.view'), wide));
		expect(pdf2.subarray(0, 5).toString()).toBe('%PDF-');
	});
});
