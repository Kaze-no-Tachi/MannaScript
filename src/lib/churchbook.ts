/** Church book wording, shared by the server, the pages and the PDFs. Keep the clerk's terms. */
export const EVENT_LABEL: Record<string, string> = {
	received_experience_baptism: 'Received by experience and baptism',
	received_letter: 'Received by letter',
	received_statement: 'Received by statement',
	received_restored: 'Restored',
	dismissed_letter: 'Dismissed by letter',
	dismissed_death: 'Dismissed by death',
	dismissed_exclusion: 'Dismissed by exclusion',
	dismissed_own_request: 'Dismissed at own request',
	letter_requested: 'Requested letter from former church'
};

/** Short form for list columns ("By letter"). */
export const EVENT_SHORT: Record<string, string> = {
	received_experience_baptism: 'By experience and baptism',
	received_letter: 'By letter',
	received_statement: 'By statement',
	received_restored: 'Restored',
	dismissed_letter: 'Dismissed by letter',
	dismissed_death: 'Dismissed by death',
	dismissed_exclusion: 'Dismissed by exclusion',
	dismissed_own_request: 'Dismissed at own request',
	letter_requested: 'Letter requested'
};

export const RECEIVED_TYPES = ['received_experience_baptism', 'received_letter', 'received_statement', 'received_restored'] as const;
export const DISMISSED_TYPES = ['dismissed_letter', 'dismissed_death', 'dismissed_exclusion', 'dismissed_own_request'] as const;

export const STATUS_LABEL: Record<string, string> = {
	member: 'Member',
	non_resident_member: 'Non-resident',
	former_member: 'Former member',
	deceased: 'Deceased',
	attender: 'Attender',
	visitor: 'Visitor',
	prospect: 'Prospect'
};

/** Chip tone per status: good, info (ink tint), neutral. */
export const STATUS_TONE: Record<string, string> = {
	member: 'good',
	non_resident_member: 'info',
	former_member: 'neutral',
	deceased: 'neutral',
	attender: 'neutral',
	visitor: 'neutral',
	prospect: 'neutral'
};

export const ROLE_LABEL: Record<string, string> = { head: 'Head of household', spouse: 'Spouse', child: 'Child', other: 'Other' };
