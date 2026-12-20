/**
 * Sunday school rules that need no database: school grades and years, ages, the promotion proposal,
 * the absentee rule and the default promotion date. Safe to import on the client.
 *
 * Grades: 0 is kindergarten, 1 to 12 the school grades. A person's grade is stored with the school year
 * it was set in (the calendar year the school year starts), so it moves up on its own each school year.
 * A school year starts on August 1.
 */

export const AUDIENCES = ['children', 'youth', 'adult'] as const;
export type Audience = (typeof AUDIENCES)[number];
export const AUDIENCE_LABEL: Record<Audience, string> = { children: 'Children', youth: 'Youth', adult: 'Adults' };

/** The school year a date falls in: 2026-09-06 and 2027-05-30 are both in school year 2026. */
export function schoolYearOf(iso: string): number {
	const y = Number(iso.slice(0, 4));
	const m = Number(iso.slice(5, 7));
	return m >= 8 ? y : y - 1;
}

/** The grade on a date, from the stored grade and the school year it was set in. Null when unknown. */
export function gradeOn(grade: number | null | undefined, gradeYear: number | null | undefined, iso: string): number | null {
	if (grade === null || grade === undefined) return null;
	const year = gradeYear ?? schoolYearOf(iso);
	return grade + (schoolYearOf(iso) - year);
}

export function gradeLabel(g: number | null | undefined): string {
	if (g === null || g === undefined) return '';
	if (g < 0) return 'Preschool';
	if (g === 0) return 'Kindergarten';
	if (g > 12) return 'Finished school';
	return `Grade ${g}`;
}

/** Age in whole years on a date. Null without a birth date. */
export function ageOn(birthDate: string | null | undefined, iso: string): number | null {
	if (!birthDate) return null;
	const by = Number(birthDate.slice(0, 4));
	const bmd = birthDate.slice(5, 10);
	const y = Number(iso.slice(0, 4));
	return y - by - (iso.slice(5, 10) < bmd ? 1 : 0);
}

export function addDays(iso: string, days: number): string {
	const d = new Date(iso + 'T12:00:00Z');
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}

export function weekday(iso: string): number {
	return new Date(iso + 'T12:00:00Z').getUTCDay();
}

/** The Sunday on or before a date. */
export function sundayOnOrBefore(iso: string): string {
	return addDays(iso, -weekday(iso));
}

/** The default promotion Sunday: the first Sunday of September of a year. */
export function firstSundayOfSeptember(year: number): string {
	const sept1 = `${year}-09-01`;
	const w = weekday(sept1);
	return addDays(sept1, w === 0 ? 0 : 7 - w);
}

/** The same Sunday last year: 52 weeks back, so it is a Sunday too. */
export function sameSundayLastYear(iso: string): string {
	return addDays(iso, -364);
}

/** Days between two ISO dates (b - a). */
export function daysBetween(a: string, b: string): number {
	return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86_400_000);
}

/** How far back a teacher may enter or change a class report. */
export const TEACHER_DAYS = 14;

/** A teacher may report for today and the 14 days before it, never ahead. */
export function withinTeacherWindow(date: string, today: string): boolean {
	const d = daysBetween(date, today);
	return d >= 0 && d <= TEACHER_DAYS;
}

// ---------------------------------------------------------------------------
// Which department audience someone belongs to (for "Not in a class")
// ---------------------------------------------------------------------------

export function audienceFor(p: { birthDate: string | null; grade: number | null; householdRole?: string | null }, iso: string): Audience {
	if (p.grade !== null) return p.grade <= 6 ? 'children' : p.grade <= 12 ? 'youth' : 'adult';
	const age = ageOn(p.birthDate, iso);
	if (age !== null) return age < 12 ? 'children' : age < 18 ? 'youth' : 'adult';
	return p.householdRole === 'child' ? 'children' : 'adult';
}

// ---------------------------------------------------------------------------
// Promotion
// ---------------------------------------------------------------------------

export interface Rules {
	ageMin: number | null;
	ageMax: number | null;
	gradeMin: number | null;
	gradeMax: number | null;
}
export interface ClassForPromotion extends Rules {
	id: string;
	name: string;
	gender: string | null;
	audience: Audience;
	/** The department's rules, used when the class has none of its own. */
	department: Rules;
	/** Department order, then the class name, decide between two classes that both fit. */
	order: number;
}
export interface StudentForPromotion {
	personId: string;
	birthDate: string | null;
	gender: string | null;
	grade: number | null;
	gradeYear: number | null;
	currentClassId: string;
}
export type Proposal =
	| { kind: 'move' | 'stay'; to: string }
	| { kind: 'graduate' }
	| { kind: 'cant_place' }
	| { kind: 'no_class' };

const hasGrade = (r: Rules) => r.gradeMin !== null || r.gradeMax !== null;
const hasAge = (r: Rules) => r.ageMin !== null || r.ageMax !== null;
const inRange = (v: number, min: number | null, max: number | null) => (min === null || v >= min) && (max === null || v <= max);

function rulesOf(c: ClassForPromotion): Rules {
	return hasGrade(c) || hasAge(c) ? c : c.department;
}

/**
 * How well a class fits a student: 2 by grade, 1 by age, 0 not at all. A class's own rules win over its
 * department's. Gender must match when the class sets one.
 */
export function fit(c: ClassForPromotion, grade: number | null, age: number | null, gender: string | null): number {
	if (c.audience === 'adult') return 0;
	if (c.gender && c.gender !== gender) return 0;
	const r = rulesOf(c);
	if (hasGrade(r) && grade !== null) return inRange(grade, r.gradeMin, r.gradeMax) ? 2 : 0;
	if (hasAge(r) && age !== null) return inRange(age, r.ageMin, r.ageMax) ? 1 : 0;
	// A grade-only class and a student with only a birth date: use the usual age for the grade (grade + 6).
	if (hasGrade(r) && age !== null) return inRange(age - 6, r.gradeMin, r.gradeMax) ? 1 : 0;
	if (hasAge(r) && grade !== null) return inRange(grade + 5, r.ageMin, r.ageMax) ? 1 : 0;
	return 0;
}

/** Next year's class for one child or youth, as of promotion Sunday. Adults are never proposed. */
export function propose(s: StudentForPromotion, classes: ClassForPromotion[], promotionDate: string): Proposal {
	const grade = gradeOn(s.grade, s.gradeYear, promotionDate);
	const age = ageOn(s.birthDate, promotionDate);
	if (grade === null && age === null) return { kind: 'cant_place' };
	if ((grade !== null && grade > 12) || (grade === null && age !== null && age >= 18)) return { kind: 'graduate' };
	const scored = classes
		.map((c) => ({ c, score: fit(c, grade, age, s.gender) }))
		.filter((x) => x.score > 0)
		.sort((a, b) => b.score - a.score || (a.c.id === s.currentClassId ? -1 : b.c.id === s.currentClassId ? 1 : 0) || a.c.order - b.c.order || a.c.name.localeCompare(b.c.name));
	if (!scored.length) return { kind: 'no_class' };
	const to = scored[0].c.id;
	return { kind: to === s.currentClassId ? 'stay' : 'move', to };
}

// ---------------------------------------------------------------------------
// Absentees
// ---------------------------------------------------------------------------

/**
 * Missing lately: absent on each of the last `weeks` Sundays the class reported (and enrolled on each of
 * them). Sundays the class did not report do not count either way.
 */
export function isMissing(reportedDates: string[], presentDates: Set<string>, joinedOn: string | null, weeks: number): boolean {
	const recent = [...reportedDates].sort().reverse().slice(0, weeks);
	if (recent.length < weeks) return false;
	if (joinedOn && recent.some((d) => d < joinedOn)) return false;
	return recent.every((d) => !presentDates.has(d));
}

/** The last n Sundays up to a date, oldest first. */
export function lastSundays(iso: string, n: number): string[] {
	const last = sundayOnOrBefore(iso);
	return Array.from({ length: n }, (_, i) => addDays(last, -7 * (n - 1 - i)));
}
