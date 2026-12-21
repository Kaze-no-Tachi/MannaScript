/** Visitation wording, shared by the server, the pages and the visitation sheet. */
export const OUTCOMES = ['visited', 'not_home', 'left_card', 'gospel_presented', 'saved', 'invited', 'prayed_with', 'phone_call'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/**
 * 'letter' is the outcome of a letter from Letters (it counts as a contact). It is not in OUTCOMES, so no
 * visit form offers it.
 */
export const OUTCOME_LABEL: Record<Outcome | 'letter', string> = {
	visited: 'Visited',
	not_home: 'Not home',
	left_card: 'Left a card',
	gospel_presented: 'Gospel presented',
	saved: 'Saved',
	invited: 'Invited to church',
	prayed_with: 'Prayed with',
	phone_call: 'Phone call',
	letter: 'Letter sent'
};

export const SOURCES = ['visitation_night', 'phone_call', 'church_service', 'bus_route', 'other'] as const;
export type Source = (typeof SOURCES)[number];

export const SOURCE_LABEL: Record<Source | 'letter', string> = {
	visitation_night: 'Visitation night',
	phone_call: 'Phone call',
	church_service: 'Church service',
	bus_route: 'Bus route',
	other: 'Other',
	letter: 'Letter'
};

/** "Due today", "Due tomorrow", "2 days late", or "Due Dec 24", from a due date (YYYY-MM-DD) and today. */
export function dueText(due: string, today = new Date()): string {
	const [y, m, d] = due.split('-').map(Number);
	const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000);
	if (days === 0) return 'Due today';
	if (days === 1) return 'Due tomorrow';
	if (days === -1) return '1 day late';
	if (days < 0) return `${-days} days late`;
	const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
	return `Due ${MONTHS[m - 1]} ${d}${y !== today.getFullYear() ? `, ${y}` : ''}`;
}
