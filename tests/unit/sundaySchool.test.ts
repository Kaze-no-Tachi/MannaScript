/** Sunday school rules without a database: grades and school years, promotion, absentees, dates. */
import { describe, it, expect } from 'vitest';
import {
	ageOn,
	audienceFor,
	firstSundayOfSeptember,
	gradeOn,
	isMissing,
	lastSundays,
	propose,
	sameSundayLastYear,
	schoolYearOf,
	withinTeacherWindow,
	type ClassForPromotion
} from '../../src/lib/sundaySchool';

const none = { ageMin: null, ageMax: null, gradeMin: null, gradeMax: null };
const cls = (id: string, rules: Partial<ClassForPromotion>, order = 1): ClassForPromotion => ({ id, name: id, gender: null, audience: 'children', ...none, department: none, order, ...rules });

describe('school grades', () => {
	it('move up on their own with the school year, which starts in August', () => {
		expect(schoolYearOf('2026-07-31')).toBe(2025);
		expect(schoolYearOf('2026-08-01')).toBe(2026);
		expect(gradeOn(3, 2025, '2026-05-01')).toBe(3);
		expect(gradeOn(3, 2025, '2026-09-06')).toBe(4);
		expect(gradeOn(3, 2025, '2028-09-03')).toBe(6);
		expect(gradeOn(null, null, '2026-09-06')).toBeNull();
	});

	it('ages count birthdays, and a person with neither is unknown', () => {
		expect(ageOn('2018-09-07', '2026-09-06')).toBe(7);
		expect(ageOn('2018-09-06', '2026-09-06')).toBe(8);
		expect(ageOn(null, '2026-09-06')).toBeNull();
	});

	it('sorts people into children, youth and adults for "Not in a class"', () => {
		expect(audienceFor({ birthDate: null, grade: 5 }, '2026-12-20')).toBe('children');
		expect(audienceFor({ birthDate: null, grade: 9 }, '2026-12-20')).toBe('youth');
		expect(audienceFor({ birthDate: '1980-01-01', grade: null }, '2026-12-20')).toBe('adult');
		expect(audienceFor({ birthDate: null, grade: null, householdRole: 'child' }, '2026-12-20')).toBe('children');
		expect(audienceFor({ birthDate: null, grade: null, householdRole: 'head' }, '2026-12-20')).toBe('adult');
	});
});

describe('promotion proposal', () => {
	const primary = cls('primary', { department: { ...none, gradeMin: 1, gradeMax: 3 } }, 3);
	const juniorBoys = cls('junior-boys', { gender: 'male', department: { ...none, gradeMin: 4, gradeMax: 6 } }, 4);
	const juniorGirls = cls('junior-girls', { gender: 'female', department: { ...none, gradeMin: 4, gradeMax: 6 } }, 4);
	const beginners = cls('beginners', { department: { ...none, ageMin: 4, ageMax: 5 } }, 2);
	const men = cls('men', { audience: 'adult' }, 6);
	const all = [beginners, primary, juniorBoys, juniorGirls, men];
	const kid = (o: Partial<Parameters<typeof propose>[0]>) => ({ personId: 'p', birthDate: null, gender: null, grade: null, gradeYear: null, currentClassId: 'primary', ...o });

	it('by grade: a third grader moves up to the junior class for their gender', () => {
		expect(propose(kid({ grade: 3, gradeYear: 2025, gender: 'male' }), all, '2026-09-06')).toEqual({ kind: 'move', to: 'junior-boys' });
		expect(propose(kid({ grade: 3, gradeYear: 2025, gender: 'female' }), all, '2026-09-06')).toEqual({ kind: 'move', to: 'junior-girls' });
	});

	it('stays when the class still fits', () => {
		expect(propose(kid({ grade: 1, gradeYear: 2025 }), all, '2026-09-06')).toEqual({ kind: 'stay', to: 'primary' });
	});

	it('by age when there is no grade', () => {
		expect(propose(kid({ birthDate: '2021-10-01', currentClassId: 'nursery' }), all, '2026-09-06')).toEqual({ kind: 'move', to: 'beginners' });
		// A grade-only class takes a child of the usual age for the grade (age 7 is about grade 1).
		expect(propose(kid({ birthDate: '2019-06-01', currentClassId: 'beginners' }), all, '2026-09-06')).toEqual({ kind: 'move', to: 'primary' });
	});

	it("a class's own rules win over its department's", () => {
		const special = cls('special', { gradeMin: 2, gradeMax: 2, department: { ...none, gradeMin: 1, gradeMax: 3 } }, 3);
		expect(propose(kid({ grade: 1, gradeYear: 2025 }), [special, primary], '2026-09-06').kind).toBe('stay');
		expect(propose(kid({ grade: 1, gradeYear: 2025, currentClassId: 'x' }), [special], '2026-09-06')).toEqual({ kind: 'move', to: 'special' });
	});

	it('missing data: no grade or birth date cannot be placed; graduates leave; no fitting class says so', () => {
		expect(propose(kid({}), all, '2026-09-06')).toEqual({ kind: 'cant_place' });
		expect(propose(kid({ grade: 12, gradeYear: 2025, currentClassId: 'teens' }), all, '2026-09-06')).toEqual({ kind: 'graduate' });
		expect(propose(kid({ birthDate: '2007-01-01', currentClassId: 'teens' }), all, '2026-09-06')).toEqual({ kind: 'graduate' });
		expect(propose(kid({ grade: 8, gradeYear: 2025, currentClassId: 'x' }), all, '2026-09-06')).toEqual({ kind: 'no_class' });
	});

	it('never places anyone in an adult class', () => {
		expect(propose(kid({ grade: 10, gradeYear: 2025 }), [men], '2026-09-06')).toEqual({ kind: 'no_class' });
	});
});

describe('absentees', () => {
	const reported = ['2026-11-22', '2026-11-29', '2026-12-06', '2026-12-13'];
	it('missing means absent on each of the last N Sundays the class reported', () => {
		expect(isMissing(reported, new Set(['2026-11-22']), null, 3)).toBe(true);
		expect(isMissing(reported, new Set(['2026-12-06']), null, 3)).toBe(false);
	});
	it('only Sundays the class reported count: too few reports is not missing', () => {
		expect(isMissing(['2026-12-13', '2026-12-06'], new Set(), null, 3)).toBe(false);
	});
	it('someone who joined during those Sundays is not missing yet', () => {
		expect(isMissing(reported, new Set(), '2026-12-01', 3)).toBe(false);
	});
});

describe('dates', () => {
	it('promotion Sunday defaults to the first Sunday of September', () => {
		expect(firstSundayOfSeptember(2026)).toBe('2026-09-06');
		expect(firstSundayOfSeptember(2024)).toBe('2024-09-01');
	});
	it('the same Sunday last year is 52 weeks back, a Sunday', () => {
		expect(sameSundayLastYear('2026-12-13')).toBe('2025-12-14');
		expect(new Date('2025-12-14T12:00:00Z').getUTCDay()).toBe(0);
	});
	it('the last 13 Sundays end on the Sunday on or before the date', () => {
		const s = lastSundays('2026-12-16', 13);
		expect(s).toHaveLength(13);
		expect(s.at(-1)).toBe('2026-12-13');
		expect(s[0]).toBe('2026-09-20');
	});
	it('teachers have today and the 14 days before, never ahead', () => {
		expect(withinTeacherWindow('2026-12-06', '2026-12-20')).toBe(true);
		expect(withinTeacherWindow('2026-12-05', '2026-12-20')).toBe(false);
		expect(withinTeacherWindow('2026-12-21', '2026-12-20')).toBe(false);
	});
});
