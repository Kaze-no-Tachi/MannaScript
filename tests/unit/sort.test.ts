/**
 * The table comparator (sortable-tables.md): last-name order, dates with blanks last in both directions,
 * money, status order, natural numbers in text, accents and case, and stable ties.
 */
import { describe, it, expect } from 'vitest';
import { compareValues, lastFirst, sortRows, statusRank, type SortDir, type SortType, type SortValue } from '../../src/lib/sort';

const by = <T>(rows: T[], get: (r: T) => SortValue, type: SortType, dir: SortDir = 'asc') => sortRows(rows, get, type, dir);

describe('table sort', () => {
	it('sorts names by last name, then first', () => {
		const names = ['Zipporah Lookalike', 'Aaron Zimmer', 'Adam Lookalike', 'Bea Abbott'];
		expect(by(names, (n) => n, 'name')).toEqual(['Bea Abbott', 'Adam Lookalike', 'Zipporah Lookalike', 'Aaron Zimmer']);
		expect(lastFirst('Zipporah Lookalike')).toBe('Lookalike Zipporah');
		// [last, first] works the same.
		const people = [{ l: 'Smith', f: 'Zed' }, { l: 'Smith', f: 'Amy' }, { l: 'Adams', f: 'Ruth' }];
		expect(by(people, (p) => [p.l, p.f], 'name').map((p) => p.f)).toEqual(['Ruth', 'Amy', 'Zed']);
	});

	it('sorts dates as dates, with blanks ("Not contacted") last in both directions', () => {
		const rows = [{ d: '2026-12-25' }, { d: null }, { d: '2026-01-09' }, { d: '' }, { d: '2025-12-31' }];
		expect(by(rows, (r) => r.d, 'date').map((r) => r.d)).toEqual(['2025-12-31', '2026-01-09', '2026-12-25', null, '']);
		expect(by(rows, (r) => r.d, 'date', 'desc').map((r) => r.d)).toEqual(['2026-12-25', '2026-01-09', '2025-12-31', null, '']);
		// Date-times and Date objects too.
		expect(compareValues('2026-12-20T09:00:00Z', new Date('2026-12-20T08:00:00Z'), 'date')).toBeGreaterThan(0);
	});

	it('sorts money and counts as numbers', () => {
		const cents = [100000, 999, 25050, 0];
		expect(by(cents, (c) => c, 'number')).toEqual([0, 999, 25050, 100000]);
		expect(by(cents, (c) => c, 'number', 'desc')).toEqual([100000, 25050, 999, 0]);
		// Zero is a value, not a blank.
		expect(by([null, 0, 5], (c) => c, 'number', 'desc')).toEqual([5, 0, null]);
	});

	it('sorts statuses in church order', () => {
		const s = ['Deceased', 'visitor', 'Former', 'attender', 'member', 'Prospect', 'non_resident_member'];
		expect(by(s, (x) => x, 'status')).toEqual(['member', 'non_resident_member', 'attender', 'visitor', 'Prospect', 'Former', 'Deceased']);
		expect(statusRank('Non-resident')).toBe(statusRank('non_resident_member'));
	});

	it('compares text naturally, ignoring case and accents', () => {
		expect(by(['Envelope 10', 'Envelope 9', 'envelope 100', 'Envelope 1'], (x) => x, 'text')).toEqual(['Envelope 1', 'Envelope 9', 'Envelope 10', 'envelope 100']);
		expect(by(['Zoe', 'émile', 'Eli', 'Ángel', 'adam'], (x) => x, 'text')).toEqual(['adam', 'Ángel', 'Eli', 'émile', 'Zoe']);
		expect(compareValues('JOSÉ', 'jose', 'text')).toBe(0);
	});

	it('keeps the default order for ties, in both directions', () => {
		const rows = [
			{ id: 'a', due: '2026-12-01' },
			{ id: 'b', due: '2026-11-01' },
			{ id: 'c', due: '2026-12-01' },
			{ id: 'd', due: '2026-11-01' }
		];
		expect(by(rows, (r) => r.due, 'date').map((r) => r.id)).toEqual(['b', 'd', 'a', 'c']);
		expect(by(rows, (r) => r.due, 'date', 'desc').map((r) => r.id)).toEqual(['a', 'c', 'b', 'd']);
	});
});
