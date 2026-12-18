/** Visitation wording, shared by the server, the pages and the visitation sheet. */
export const OUTCOMES = ['visited', 'not_home', 'left_card', 'gospel_presented', 'saved', 'invited', 'prayed_with', 'phone_call'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const OUTCOME_LABEL: Record<Outcome, string> = {
	visited: 'Visited',
	not_home: 'Not home',
	left_card: 'Left a card',
	gospel_presented: 'Gospel presented',
	saved: 'Saved',
	invited: 'Invited to church',
	prayed_with: 'Prayed with',
	phone_call: 'Phone call'
};

export const SOURCES = ['visitation_night', 'phone_call', 'church_service', 'bus_route', 'other'] as const;
export type Source = (typeof SOURCES)[number];

export const SOURCE_LABEL: Record<Source, string> = {
	visitation_night: 'Visitation night',
	phone_call: 'Phone call',
	church_service: 'Church service',
	bus_route: 'Bus route',
	other: 'Other'
};
