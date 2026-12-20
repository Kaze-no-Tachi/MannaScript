/** Rules behind the standard reports (reports.md part 1): the visitor funnel and Givers to check on. */
import { describe, it, expect } from 'vitest';
import { funnel, isLapsed, lapsedWindow, daysFrom, FUNNEL_STEPS, SPIRITUAL_STEPS, type FunnelPerson } from '../../src/lib/standardReports';

const p = (id: string, firstVisit: string, more: Partial<FunnelPerson> = {}): FunnelPerson => ({ id, firstVisit, returned: null, saved: null, baptized: null, joined: null, ...more });

describe('visitor funnel', () => {
	const people = [
		p('a', '2026-01-04', { returned: '2026-01-11', saved: '2026-01-25', baptized: '2026-02-15', joined: '2026-02-15' }),
		p('b', '2026-01-04', { returned: '2026-01-18', saved: '2026-03-01' }),
		p('c', '2026-02-01', { returnedUndated: true }),
		p('d', '2026-02-08'),
		p('e', '2026-03-01', { returned: '2026-03-08', joined: '2026-06-07' })
	];

	it('counts each step, with the share of first visits and who reached it', () => {
		const rows = funnel(people);
		expect(rows.map((r) => [r.step, r.count, r.percent])).toEqual([
			['first_visit', 5, 100],
			['returned', 4, 80],
			['saved', 2, 40],
			['baptized', 1, 20],
			['joined', 2, 40]
		]);
		expect(rows.find((r) => r.step === 'returned')!.ids).toEqual(['a', 'b', 'c', 'e']);
	});

	it('takes medians from the first visit and from the step before, from dated steps only', () => {
		const rows = Object.fromEntries(funnel(people).map((r) => [r.step, r]));
		// Came back after 7, 14 and 7 days (c has no date).
		expect(rows.returned.medianFromFirst).toBe(7);
		expect(rows.returned.medianFromPrevious).toBe(7);
		// Saved 21 and 56 days after the first visit; 14 and 42 days after coming back.
		expect(rows.saved.medianFromFirst).toBe(39);
		expect(rows.saved.medianFromPrevious).toBe(28);
		expect(rows.baptized.medianFromPrevious).toBe(21);
		// Joined: a after 42 days (0 after baptism), e after 98 days (no baptism, so no "step before").
		expect(rows.joined.medianFromFirst).toBe(70);
		expect(rows.joined.medianFromPrevious).toBe(0);
		expect(rows.first_visit.medianFromFirst).toBeNull();
	});

	it('leaves out saved and baptized when asked, and measures joined from coming back', () => {
		const steps = FUNNEL_STEPS.filter((s) => !SPIRITUAL_STEPS.includes(s));
		const rows = funnel(people, steps);
		expect(rows.map((r) => r.step)).toEqual(['first_visit', 'returned', 'joined']);
		// a: came back Jan 11, joined Feb 15 (35 days); e: Mar 8 to Jun 7 (91 days).
		expect(rows[2].medianFromPrevious).toBe(63);
	});

	it('is empty-safe', () => {
		expect(funnel([]).every((r) => r.count === 0 && r.percent === 0 && r.medianFromFirst === null)).toBe(true);
		expect(daysFrom('2026-01-01', '2026-03-01')).toBe(59);
	});
});

describe('givers to check on', () => {
	it('looks at the year before the last 90 days', () => {
		expect(lapsedWindow('2026-12-20')).toEqual({ gaveFrom: '2025-09-22', gaveTo: '2026-09-21', quietFrom: '2026-09-22', quietTo: '2026-12-20' });
	});
	it('lists someone who gave then, and nothing in the last 90 days', () => {
		const today = '2026-12-20';
		expect(isLapsed(['2026-06-01'], today)).toBe(true);
		expect(isLapsed(['2026-06-01', '2026-12-01'], today)).toBe(false);
		expect(isLapsed(['2026-09-22'], today)).toBe(false);
		expect(isLapsed(['2026-09-21'], today)).toBe(true);
		// Gave only longer ago than that: not someone who just stopped.
		expect(isLapsed(['2025-09-21'], today)).toBe(false);
		expect(isLapsed([], today)).toBe(false);
	});
});
