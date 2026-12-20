/** The shared report shape (reports.md): date ranges, cells, totals, medians and the chart SVG. */
import { describe, it, expect } from 'vitest';
import { cellText, csvValue, median, monthsIn, rangeFromParams, rangeText, resolveRange, totalsOf, yearBefore } from '../../src/lib/reports';
import { chartSvg } from '../../src/lib/reportChart';

describe('date ranges', () => {
	it('moves with today', () => {
		expect(resolveRange('this_year', '2026-12-20')).toEqual({ preset: 'this_year', from: '2026-01-01', to: '2026-12-31' });
		expect(resolveRange('last_year', '2026-03-01')).toEqual({ preset: 'last_year', from: '2025-01-01', to: '2025-12-31' });
		expect(resolveRange('last_12_months', '2026-12-20')).toEqual({ preset: 'last_12_months', from: '2025-12-21', to: '2026-12-20' });
		expect(resolveRange('last_90_days', '2026-03-31')).toEqual({ preset: 'last_90_days', from: '2026-01-01', to: '2026-03-31' });
	});
	it('takes a custom range, swapped if backwards, and falls back on a bad one', () => {
		expect(resolveRange('custom', '2026-12-20', { from: '2026-06-01', to: '2026-02-01' })).toEqual({ preset: 'custom', from: '2026-02-01', to: '2026-06-01' });
		expect(resolveRange('custom', '2026-12-20', { from: 'nope' })).toEqual({ preset: 'custom', from: '2026-01-01', to: '2026-12-20' });
		expect(rangeFromParams(new URLSearchParams('range=bogus'), '2026-12-20').preset).toBe('this_year');
	});
	it('finds the same range last year (leap day included) and the months in it', () => {
		expect(yearBefore({ preset: 'custom', from: '2024-02-29', to: '2024-03-31' })).toEqual({ preset: 'custom', from: '2023-02-28', to: '2023-03-31' });
		expect(monthsIn({ preset: 'custom', from: '2025-11-15', to: '2026-02-01' })).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
		expect(rangeText({ preset: 'this_year', from: '2026-01-01', to: '2026-12-31' })).toBe('January 1 to December 31, 2026');
	});
});

describe('cells and totals', () => {
	it('shows money, dates and months, and writes plain values to CSV', () => {
		expect(cellText('cents', 123456)).toBe('$1,234.56');
		expect(cellText('date', '2026-03-05')).toBe('Mar 5, 2026');
		expect(cellText('month', '2026-03')).toBe('March 2026');
		expect(cellText('int', null)).toBe('');
		expect(csvValue('cents', 123456)).toBe('1234.56');
	});
	it('sums only the columns marked total, and takes medians', () => {
		const cols = [{ key: 'n', label: 'N', type: 'int' as const, total: true }, { key: 'x', label: 'X', type: 'int' as const }];
		expect(totalsOf(cols, [{ n: 2, x: 5 }, { n: 3, x: 1 }])).toEqual({ n: 5 });
		expect(median([])).toBeNull();
		expect(median([9, 1, 5])).toBe(5);
		expect(median([1, 2, 3, 10])).toBe(3);
	});
});

describe('chart SVG', () => {
	it('draws two series with a legend, escapes text, and has no script', () => {
		const svg = chartSvg({ kind: 'line', title: 'Salvations <by month>', labels: ['Jan', 'Feb', 'Mar'], series: [{ label: '2026', values: [1, 4, null] }, { label: '2025', values: [2, 2, 3] }] });
		expect(svg.startsWith('<svg')).toBe(true);
		expect(svg).toContain('&lt;by month&gt;');
		expect(svg).not.toMatch(/<script|on\w+=/i);
		expect(svg.match(/<path /g)).toHaveLength(2);
		const bars = chartSvg({ kind: 'bar', title: 'Giving', labels: ['Jan'], series: [{ label: 'This year', values: [12345] }], valueType: 'cents' });
		expect(bars.match(/<rect /g)).toHaveLength(1);
	});
});
