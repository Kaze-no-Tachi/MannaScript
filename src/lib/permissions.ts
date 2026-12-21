/**
 * The access-control matrix from docs/PRD.md ("Access control (ACL)"), as data.
 * Built-in roles, their permissions and the route permission tests are all generated from this one table.
 * Safe to import on the client (no server code).
 */

export const AREAS = [
	'members',
	'spiritual',
	'pastoral',
	'givingEntry',
	'givingHistory',
	'sundaySchool',
	'admin',
	'visitation',
	'groups',
	'attendance',
	'letters',
	'documents'
] as const;
export type Area = (typeof AREAS)[number];

export type Level =
	| 'none'
	| 'view'
	| 'edit'
	/** Counter: name and envelope only */
	| 'name_envelope'
	/** Counter: only the offering they are entering */
	| 'open_batch'
	/** Teacher: own class only */
	| 'own_class'
	/** Usher: enter service head counts, without seeing the reports */
	| 'record'
	/** Letters: make and print them, without changing the templates */
	| 'send';

/** PRD table, row for row. */
export const MATRIX = {
	administrator: { name: 'Administrator', members: 'edit', spiritual: 'edit', pastoral: 'none', givingEntry: 'none', givingHistory: 'none', sundaySchool: 'edit', admin: 'edit', visitation: 'edit', groups: 'edit', attendance: 'edit', letters: 'edit', documents: 'view' },
	pastor: { name: 'Pastor', members: 'edit', spiritual: 'edit', pastoral: 'edit', givingEntry: 'none', givingHistory: 'view', sundaySchool: 'view', admin: 'none', visitation: 'edit', groups: 'edit', attendance: 'edit', letters: 'edit', documents: 'view' },
	clerk: { name: 'Clerk', members: 'edit', spiritual: 'edit', pastoral: 'none', givingEntry: 'none', givingHistory: 'none', sundaySchool: 'view', admin: 'none', visitation: 'edit', groups: 'edit', attendance: 'edit', letters: 'edit', documents: 'view' },
	treasurer: { name: 'Treasurer', members: 'view', spiritual: 'none', pastoral: 'none', givingEntry: 'edit', givingHistory: 'edit', sundaySchool: 'none', admin: 'none', visitation: 'none', groups: 'none', attendance: 'none', letters: 'none', documents: 'none' },
	counter: { name: 'Counter', members: 'name_envelope', spiritual: 'none', pastoral: 'none', givingEntry: 'open_batch', givingHistory: 'none', sundaySchool: 'none', admin: 'none', visitation: 'none', groups: 'none', attendance: 'none', letters: 'none', documents: 'none' },
	superintendent: { name: 'Superintendent', members: 'view', spiritual: 'view', pastoral: 'none', givingEntry: 'none', givingHistory: 'none', sundaySchool: 'edit', admin: 'none', visitation: 'none', groups: 'none', attendance: 'none', letters: 'none', documents: 'none' },
	teacher: { name: 'Teacher', members: 'own_class', spiritual: 'none', pastoral: 'none', givingEntry: 'none', givingHistory: 'none', sundaySchool: 'own_class', admin: 'none', visitation: 'none', groups: 'none', attendance: 'none', letters: 'none', documents: 'none' },
	deacon: { name: 'Deacon (read-only)', members: 'view', spiritual: 'view', pastoral: 'none', givingEntry: 'none', givingHistory: 'none', sundaySchool: 'view', admin: 'none', visitation: 'none', groups: 'none', attendance: 'none', letters: 'none', documents: 'view' },
	visitation: { name: 'Visitation team', members: 'view', spiritual: 'none', pastoral: 'none', givingEntry: 'none', givingHistory: 'none', sundaySchool: 'none', admin: 'none', visitation: 'edit', groups: 'none', attendance: 'none', letters: 'none', documents: 'none' },
	usher: { name: 'Usher', members: 'none', spiritual: 'none', pastoral: 'none', givingEntry: 'none', givingHistory: 'none', sundaySchool: 'none', admin: 'none', visitation: 'none', groups: 'none', attendance: 'record', letters: 'none', documents: 'none' }
} as const satisfies Record<string, { name: string } & Record<Area, Level>>;

export type BuiltinRoleKey = keyof typeof MATRIX;
export const BUILTIN_ROLE_KEYS = Object.keys(MATRIX) as BuiltinRoleKey[];

/** Every permission the server checks. */
export const PERMISSIONS = {
	'people.view': 'See the people list, profiles, households, directory, church roll and membership events',
	'people.edit': 'Add and change people, households, relationships, photos and membership events',
	'people.names': 'Look up a name by envelope number (counters)',
	'people.class': 'See only the people in the classes they teach',
	'spiritual.view': 'See salvation and baptism records',
	'spiritual.edit': 'Record salvation and baptism',
	'pastoral.view': 'Read pastoral notes',
	'pastoral.edit': 'Write pastoral notes',
	'giving.batch': 'Count an offering and enter its gifts (only offerings they opened, while open)',
	'giving.entry': 'Enter gifts into any open offering',
	'giving.view': 'See giving units, contributions, giving history and fund reports',
	'giving.edit': 'Manage giving units, envelope numbers, funds, and import giving history',
	'ss.view': 'See Sunday school classes',
	'ss.edit': 'Manage Sunday school classes',
	'ss.class': 'Take attendance for their own class',
	'admin.users': 'Manage users and roles',
	'admin.settings': 'Church settings, custom fields, backups and restore',
	'audit.view': 'Read the audit log',
	'visitation.log': 'Record and edit visits (a Saved visit also records the salvation)',
	'groups.view': 'See every group (classes, ministries, committees, teams) and its members',
	'groups.edit': 'Add and change groups, their members and attendance',
	'attendance.record': 'Enter and correct the head count for each service',
	'attendance.view': 'See the attendance report (head counts by service)',
	'letters.send': 'Write and print letters to people and households, and email them when the template allows',
	'letters.manage': 'Change the letter templates (Settings, Letters)',
	'documents.leaders': 'Open documents marked for leaders on people and households'
} as const;
export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

const LEVEL_PERMS: Record<Area, Partial<Record<Level, Permission[]>>> = {
	members: {
		view: ['people.view'],
		edit: ['people.view', 'people.edit'],
		name_envelope: ['people.names'],
		own_class: ['people.class']
	},
	spiritual: { view: ['spiritual.view'], edit: ['spiritual.view', 'spiritual.edit'] },
	pastoral: { view: ['pastoral.view'], edit: ['pastoral.view', 'pastoral.edit'] },
	givingEntry: { edit: ['giving.entry'], open_batch: ['giving.batch'] },
	givingHistory: { view: ['giving.view'], edit: ['giving.view', 'giving.edit'] },
	sundaySchool: { view: ['ss.view'], edit: ['ss.view', 'ss.edit'], own_class: ['ss.class'] },
	admin: { edit: ['admin.users', 'admin.settings', 'audit.view'] },
	visitation: { edit: ['visitation.log'] },
	groups: { view: ['groups.view'], edit: ['groups.view', 'groups.edit'] },
	attendance: { view: ['attendance.view'], edit: ['attendance.view', 'attendance.record'], record: ['attendance.record'] },
	letters: { send: ['letters.send'], edit: ['letters.send', 'letters.manage'] },
	/** view: open documents marked Leaders (People documents need only people.view; Pastor only needs pastoral.view). */
	documents: { view: ['documents.leaders'] }
};

export function permissionsForRow(row: Record<Area, Level>): Permission[] {
	const out = new Set<Permission>();
	for (const area of AREAS) for (const p of LEVEL_PERMS[area][row[area]] ?? []) out.add(p);
	return [...out].sort();
}

export function builtinPermissions(key: BuiltinRoleKey): Permission[] {
	return permissionsForRow(MATRIX[key]);
}

/** Any of these means the role touches giving: two-factor is required and the idle timeout is 30 minutes. */
export const GIVING_PERMISSIONS: Permission[] = ['giving.batch', 'giving.entry', 'giving.view', 'giving.edit'];

export function hasGivingPermission(perms: Iterable<string>): boolean {
	for (const p of perms) if ((GIVING_PERMISSIONS as string[]).includes(p)) return true;
	return false;
}

export const GIVING_IDLE_MINUTES = 30;
export const DEFAULT_IDLE_MINUTES = 120;

export function defaultIdleMinutes(perms: Iterable<string>): number {
	return hasGivingPermission(perms) ? GIVING_IDLE_MINUTES : DEFAULT_IDLE_MINUTES;
}
