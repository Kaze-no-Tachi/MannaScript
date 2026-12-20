/**
 * Pure rules behind the standard reports (reports.md part 1), kept apart from the database so they can
 * be tested on their own: the visitor funnel and the "Givers to check on" window. Safe on the client.
 */
import { median } from './reports';

const DAY = 86_400_000;
const t = (iso: string) => Date.parse(`${iso}T12:00:00Z`);

/** Whole days from a to b (b later gives a positive number). */
export function daysFrom(a: string, b: string): number {
	return Math.round((t(b) - t(a)) / DAY);
}

export function addDaysIso(iso: string, days: number): string {
	const d = new Date(t(iso) + days * DAY);
	return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Visitor funnel
// ---------------------------------------------------------------------------

export const FUNNEL_STEPS = ['first_visit', 'returned', 'saved', 'baptized', 'joined'] as const;
export type FunnelStep = (typeof FUNNEL_STEPS)[number];

export const FUNNEL_LABEL: Record<FunnelStep, string> = {
	first_visit: 'First visit',
	returned: 'Came back',
	saved: 'Saved',
	baptized: 'Baptized',
	joined: 'Joined the church'
};

/** Steps that read salvation and baptism records: only with spiritual.view. */
export const SPIRITUAL_STEPS: FunnelStep[] = ['saved', 'baptized'];

/**
 * One visitor whose first visit falls in the range, with the date they reached each later step (on or
 * after the first visit; null when they haven't). `returnedUndated` marks someone known to have come back
 * (now an attender, say) without a date to measure.
 */
export interface FunnelPerson {
	id: string;
	firstVisit: string;
	returned: string | null;
	returnedUndated?: boolean;
	saved: string | null;
	baptized: string | null;
	joined: string | null;
}

export interface FunnelRow {
	step: FunnelStep;
	label: string;
	/** People who reached this step. */
	count: number;
	/** Of the first visits, as a whole percent. */
	percent: number;
	/** Median days from the first visit to this step (people with a date only). */
	medianFromFirst: number | null;
	/** Median days from the step before to this one, for people with both dates. */
	medianFromPrevious: number | null;
	/** Who reached it, for the list each count opens. */
	ids: string[];
}

export function reached(p: FunnelPerson, step: FunnelStep): boolean {
	switch (step) {
		case 'first_visit':
			return true;
		case 'returned':
			return Boolean(p.returned || p.returnedUndated);
		default:
			return Boolean(p[step]);
	}
}

const dateOf = (p: FunnelPerson, step: FunnelStep): string | null => (step === 'first_visit' ? p.firstVisit : p[step]);

/**
 * The funnel: for each step, how many reached it, the share of first visits, and the median days from
 * the first visit and from the step before. Steps can be left out (saved and baptized without
 * spiritual.view); "the step before" is then the one before among those shown.
 */
export function funnel(people: FunnelPerson[], steps: readonly FunnelStep[] = FUNNEL_STEPS): FunnelRow[] {
	const total = people.length;
	return steps.map((step, i) => {
		const who = people.filter((p) => reached(p, step));
		const prev = i > 0 ? steps[i - 1] : null;
		const fromFirst = who.flatMap((p) => {
			const d = dateOf(p, step);
			return d && step !== 'first_visit' ? [daysFrom(p.firstVisit, d)] : [];
		});
		const fromPrev = prev
			? who.flatMap((p) => {
					const a = dateOf(p, prev);
					const b = dateOf(p, step);
					return a && b ? [daysFrom(a, b)] : [];
				})
			: [];
		return {
			step,
			label: FUNNEL_LABEL[step],
			count: who.length,
			percent: total ? Math.round((who.length / total) * 100) : 0,
			medianFromFirst: step === 'first_visit' ? null : median(fromFirst),
			medianFromPrevious: step === 'first_visit' ? null : median(fromPrev),
			ids: who.map((p) => p.id)
		};
	});
}

// ---------------------------------------------------------------------------
// Givers to check on
// ---------------------------------------------------------------------------

export const QUIET_DAYS = 90;
export const LOOKBACK_DAYS = 365;

/**
 * "Givers to check on": gave at some point in the 12 months before the last 90 days, and nothing in the
 * last 90 days (today included). For pastoral care, not collections.
 */
export function lapsedWindow(today: string): { gaveFrom: string; gaveTo: string; quietFrom: string; quietTo: string } {
	const quietFrom = addDaysIso(today, -(QUIET_DAYS - 1));
	const gaveTo = addDaysIso(quietFrom, -1);
	const gaveFrom = addDaysIso(gaveTo, -(LOOKBACK_DAYS - 1));
	return { gaveFrom, gaveTo, quietFrom, quietTo: today };
}

/** Whether a giver with these gift dates belongs on the list for `today`. */
export function isLapsed(giftDates: string[], today: string): boolean {
	const w = lapsedWindow(today);
	const gaveBefore = giftDates.some((d) => d >= w.gaveFrom && d <= w.gaveTo);
	const gaveLately = giftDates.some((d) => d >= w.quietFrom && d <= w.quietTo);
	return gaveBefore && !gaveLately;
}
