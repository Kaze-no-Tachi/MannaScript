/**
 * Custom reports (reports.md part 2): what a report can list and which fields it can show, group by and
 * sort by. This is the whitelist: a stored report names only these keys (plus `custom:<key>` for a person's
 * custom field), and the server turns each key into its own SQL (src/lib/server/reports/custom.ts). Nothing
 * a person types ever becomes SQL. Safe on the client (the builder reads it).
 */
import type { Permission } from './permissions';
import type { ColumnType, RangePreset } from './reports';

export const SUBJECTS = ['people', 'households', 'gifts', 'visits', 'spiritual', 'attendance'] as const;
export type Subject = (typeof SUBJECTS)[number];

export const SUBJECT_LABEL: Record<Subject, string> = {
	people: 'People',
	households: 'Households',
	gifts: 'Gifts',
	visits: 'Visits',
	spiritual: 'Spiritual records',
	attendance: 'Attendance (service counts)'
};

export const SUBJECT_BLURB: Record<Subject, string> = {
	people: 'One row per person in the church book',
	households: 'One row per household',
	gifts: 'One row per gift',
	visits: 'One row per visit',
	spiritual: 'One row per salvation or baptism',
	attendance: 'One row per service head count'
};

/** Every permission a subject needs (all of them). Visits are readable by anyone who can see the person. */
export const SUBJECT_NEEDS: Record<Subject, Permission[]> = {
	people: ['people.view'],
	households: ['people.view'],
	gifts: ['giving.view'],
	visits: ['people.view'],
	spiritual: ['people.view', 'spiritual.view'],
	attendance: ['attendance.view']
};

/** Who may open the report builder and Custom reports at all. */
export const BUILDER_ANY: Permission[] = ['people.view', 'giving.view', 'attendance.view'];

export function subjectVisible(perms: Iterable<string>, subject: Subject): boolean {
	const held = new Set(perms);
	return SUBJECT_NEEDS[subject].every((p) => held.has(p));
}

export interface FieldDef {
	key: string;
	label: string;
	type: ColumnType;
	/** Giving data: dropped for anyone without giving.view. */
	giving?: boolean;
	needs?: Permission[];
	/** Can be the report's "group by" field. */
	group?: boolean;
	/** Summed in totals (counts and money). */
	total?: boolean;
	/** The row field that holds a link for this cell. */
	hrefKey?: string;
}

const spiritual: Permission[] = ['spiritual.view'];

export const FIELDS: Record<Subject, FieldDef[]> = {
	people: [
		{ key: 'name', label: 'Name', type: 'name', hrefKey: 'personHref' },
		{ key: 'firstName', label: 'First name', type: 'text' },
		{ key: 'lastName', label: 'Last name', type: 'text', group: true },
		{ key: 'status', label: 'Status', type: 'text', group: true },
		{ key: 'household', label: 'Household', type: 'text', group: true, hrefKey: 'householdHref' },
		{ key: 'householdRole', label: 'Household role', type: 'text', group: true },
		{ key: 'gender', label: 'Gender', type: 'text', group: true },
		{ key: 'birthDate', label: 'Birth date', type: 'date', hrefKey: 'editHref' },
		{ key: 'age', label: 'Age', type: 'int' },
		{ key: 'birthMonth', label: 'Birthday month', type: 'text', group: true },
		{ key: 'weddingDate', label: 'Anniversary', type: 'date' },
		{ key: 'email', label: 'Email', type: 'text', hrefKey: 'editHref' },
		{ key: 'mobilePhone', label: 'Mobile phone', type: 'text', hrefKey: 'editHref' },
		{ key: 'homePhone', label: 'Home phone', type: 'text' },
		{ key: 'address', label: 'Address', type: 'text', hrefKey: 'editHref' },
		{ key: 'city', label: 'City', type: 'text', group: true },
		{ key: 'state', label: 'State', type: 'text', group: true },
		{ key: 'postalCode', label: 'ZIP', type: 'text', group: true },
		{ key: 'firstVisitDate', label: 'First visit', type: 'date' },
		{ key: 'firstVisitMonth', label: 'First visit month', type: 'month', group: true },
		{ key: 'receivedDate', label: 'Received', type: 'date' },
		{ key: 'receivedHow', label: 'Received how', type: 'text', group: true },
		{ key: 'dismissedDate', label: 'Dismissed', type: 'date' },
		{ key: 'class', label: 'Sunday school class', type: 'text', group: true },
		{ key: 'groups', label: 'Groups', type: 'text' },
		{ key: 'tags', label: 'Tags', type: 'text' },
		{ key: 'documents', label: 'Documents', type: 'int', total: true },
		{ key: 'documentCategories', label: 'Documents by category', type: 'text' },
		{ key: 'savedDate', label: 'Saved', type: 'date', needs: spiritual },
		{ key: 'baptismDate', label: 'Baptized', type: 'date', needs: spiritual },
		{ key: 'baptized', label: 'Baptism', type: 'text', needs: spiritual, group: true },
		{ key: 'envelope', label: 'Envelope', type: 'text', giving: true },
		{ key: 'count', label: 'People', type: 'int', total: true }
	],
	households: [
		{ key: 'name', label: 'Household', type: 'text', hrefKey: 'householdHref' },
		{ key: 'familyName', label: 'Family name', type: 'text' },
		{ key: 'address', label: 'Address', type: 'text' },
		{ key: 'city', label: 'City', type: 'text', group: true },
		{ key: 'state', label: 'State', type: 'text', group: true },
		{ key: 'postalCode', label: 'ZIP', type: 'text', group: true },
		{ key: 'homePhone', label: 'Home phone', type: 'text' },
		{ key: 'members', label: 'People', type: 'int', total: true },
		{ key: 'memberNames', label: 'Who lives there', type: 'text' },
		{ key: 'tags', label: 'Tags', type: 'text' },
		{ key: 'documents', label: 'Documents', type: 'int', total: true },
		{ key: 'documentCategories', label: 'Documents by category', type: 'text' },
		{ key: 'envelope', label: 'Envelope', type: 'text', giving: true }
	],
	gifts: [
		{ key: 'giftDate', label: 'Date', type: 'date' },
		{ key: 'month', label: 'Month', type: 'month', group: true },
		{ key: 'year', label: 'Year', type: 'text', group: true },
		{ key: 'giver', label: 'Giver', type: 'text', giving: true, group: true },
		{ key: 'envelope', label: 'Envelope', type: 'text', giving: true },
		{ key: 'fund', label: 'Fund', type: 'text', group: true },
		{ key: 'method', label: 'Method', type: 'text', group: true },
		{ key: 'checkNumber', label: 'Check number', type: 'text', giving: true },
		{ key: 'amount', label: 'Amount', type: 'cents', giving: true, total: true },
		{ key: 'count', label: 'Gifts', type: 'int', total: true }
	],
	visits: [
		{ key: 'visitDate', label: 'Date', type: 'date' },
		{ key: 'month', label: 'Month', type: 'month', group: true },
		{ key: 'name', label: 'Who was visited', type: 'name', hrefKey: 'personHref' },
		{ key: 'household', label: 'Household', type: 'text', group: true },
		{ key: 'outcomes', label: 'Outcome', type: 'text' },
		{ key: 'workers', label: 'Who went', type: 'text' },
		{ key: 'worker', label: 'Worker (first named)', type: 'text', group: true },
		{ key: 'source', label: 'How', type: 'text', group: true },
		{ key: 'nextStep', label: 'Next step', type: 'text' },
		{ key: 'nextStepDue', label: 'Next step due', type: 'date' },
		{ key: 'count', label: 'Visits', type: 'int', total: true }
	],
	spiritual: [
		{ key: 'type', label: 'Record', type: 'text', group: true },
		{ key: 'eventDate', label: 'Date', type: 'date' },
		{ key: 'month', label: 'Month', type: 'month', group: true },
		{ key: 'year', label: 'Year', type: 'text', group: true },
		{ key: 'name', label: 'Name', type: 'name', hrefKey: 'personHref' },
		{ key: 'status', label: 'Status', type: 'text', group: true },
		{ key: 'household', label: 'Household', type: 'text' },
		{ key: 'place', label: 'Place or church', type: 'text' },
		{ key: 'byWhom', label: 'By whom', type: 'text', group: true },
		{ key: 'elsewhere', label: 'At another church', type: 'text', group: true },
		{ key: 'count', label: 'Records', type: 'int', total: true }
	],
	attendance: [
		{ key: 'countDate', label: 'Date', type: 'date' },
		{ key: 'month', label: 'Month', type: 'month', group: true },
		{ key: 'year', label: 'Year', type: 'text', group: true },
		{ key: 'weekday', label: 'Day', type: 'text', group: true },
		{ key: 'service', label: 'Service', type: 'text', group: true },
		{ key: 'total', label: 'Total', type: 'int', total: true },
		{ key: 'children', label: 'Children', type: 'int', total: true },
		{ key: 'visitors', label: 'Visitors', type: 'int', total: true },
		{ key: 'note', label: 'Note', type: 'text' }
	]
};

/** The date fields a report can filter on with a relative range ("last 90 days", "this year"). */
export const DATE_FIELDS: Record<Subject, { key: string; label: string }[]> = {
	people: [
		{ key: 'firstVisitDate', label: 'First visit' },
		{ key: 'receivedDate', label: 'Received' },
		{ key: 'dismissedDate', label: 'Dismissed' },
		{ key: 'createdAt', label: 'Added to the church book' }
	],
	households: [],
	gifts: [{ key: 'giftDate', label: 'Gift date' }],
	visits: [{ key: 'visitDate', label: 'Visit date' }],
	spiritual: [{ key: 'eventDate', label: 'Record date' }],
	attendance: [{ key: 'countDate', label: 'Date' }]
};

export const DEFAULT_COLUMNS: Record<Subject, string[]> = {
	people: ['name', 'status', 'household', 'mobilePhone', 'email'],
	households: ['name', 'address', 'city', 'homePhone', 'members'],
	gifts: ['giftDate', 'giver', 'fund', 'amount'],
	visits: ['visitDate', 'name', 'outcomes', 'workers'],
	spiritual: ['eventDate', 'type', 'name', 'place', 'byWhom'],
	attendance: ['countDate', 'service', 'total', 'children', 'visitors']
};

/** What a person can be missing ("Missing information"). No baptism needs spiritual.view. */
export const MISSING = ['birthDate', 'address', 'phone', 'email', 'baptism'] as const;
export type Missing = (typeof MISSING)[number];
export const MISSING_LABEL: Record<Missing, string> = {
	birthDate: 'No birth date',
	address: 'No address',
	phone: 'No phone',
	email: 'No email',
	baptism: 'No baptism record'
};

/** A person's custom field as a column: `custom:<field key>`. */
export const CUSTOM_PREFIX = 'custom:';

/**
 * A stored report's filters: the list filter bar's JSON (status, tags, gender, age, birthday month,
 * household role, custom field; see listFiltersSchema), plus group or class, missing information, a
 * date field with a relative range that moves with time, and a few filters for one subject.
 */
export interface ReportFilters {
	q?: string;
	status?: string;
	gender?: 'male' | 'female';
	birthdayMonth?: number;
	ageMin?: number;
	ageMax?: number;
	householdRole?: 'head' | 'spouse' | 'child' | 'other';
	customKey?: string;
	customValue?: string;
	tags?: string;
	tagMode?: 'all' | 'any';
	groupId?: string;
	missing?: Missing[];
	date?: { field: string; preset: RangePreset; from?: string; to?: string };
	/** Gifts. */
	fundId?: string;
	method?: 'cash' | 'check' | 'other' | 'noncash';
	/** Visits. */
	outcome?: string;
	/** Spiritual records. */
	recordType?: 'salvation' | 'baptism';
	/** Attendance. */
	serviceId?: string;
}

/** Which filters each subject offers in the builder (the people filters apply to the person in the row). */
export const SUBJECT_FILTERS: Record<Subject, ('person' | 'household' | 'missing' | 'group' | 'fund' | 'method' | 'outcome' | 'recordType' | 'service')[]> = {
	people: ['person', 'group', 'missing'],
	households: ['household', 'group', 'missing'],
	gifts: ['fund', 'method'],
	visits: ['person', 'outcome'],
	spiritual: ['person', 'recordType'],
	attendance: ['service']
};

export interface ReportDefinition {
	name: string;
	description?: string | null;
	subject: Subject;
	filters: ReportFilters;
	columns: string[];
	groupBy?: string | null;
	sort?: { key: string; dir: 'asc' | 'desc' } | null;
	sharedRoles?: string[];
}
