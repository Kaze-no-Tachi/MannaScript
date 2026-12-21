/**
 * MannaScript database schema.
 *
 * Rules that shape this file:
 * - The person is the hub. Membership status is derived from membership events, never stored.
 * - Money is integer cents. Event dates (salvation, baptism, received, gift date) are `date`.
 * - People and households are soft-deleted (`deleted_at`).
 * - No column anywhere holds a Social Security, bank account, routing or card number.
 * - The audit log is append-only (enforced by a trigger in migration 0001).
 */
import { sql } from 'drizzle-orm';
import {
	pgTable,
	text,
	uuid,
	boolean,
	timestamp,
	date,
	integer,
	bigint,
	bigserial,
	jsonb,
	primaryKey,
	index,
	uniqueIndex,
	check,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';

const ts = (name?: string) =>
	name ? timestamp(name, { withTimezone: true }) : timestamp({ withTimezone: true });
const created = () => ts().notNull().defaultNow();
const updated = () => ts().notNull().defaultNow();
const day = () => date({ mode: 'string' });
/**
 * Made by the demo church (seed.ts), or marked as the demo's by migration 0032. Settings, Go live removes
 * every demo row after a dry run, conflict choices and a backup. Real records never carry it.
 */
const demoFlag = () => boolean().notNull().default(false);

// ---------------------------------------------------------------------------
// Auth (Better Auth core + two-factor plugin), plus a few MannaScript columns.
// ---------------------------------------------------------------------------

export const user = pgTable('user', {
	id: text().primaryKey(),
	demo: demoFlag(),
	name: text().notNull(),
	email: text().notNull().unique(),
	emailVerified: boolean().notNull().default(false),
	image: text(),
	createdAt: created(),
	updatedAt: updated(),
	twoFactorEnabled: boolean().default(false),
	/** Set by an administrator: this account must use two-factor sign-in. Anyone may turn it on for themselves. */
	twoFactorRequired: boolean().notNull().default(false),
	/** Disabled users cannot sign in. They can be enabled again. */
	active: boolean().notNull().default(true),
	/**
	 * Deleted users who worked on records: their sign-in methods are wiped and their name stays on that
	 * history. The email is moved to deletedEmail (and email set to a placeholder) so the address is free
	 * for a new account. Users who never did anything are removed outright instead.
	 */
	deletedAt: ts(),
	deletedEmail: text(),
	/** Optional link to the person record for this user (used for teachers and later self-service). */
	personId: uuid(),
	/** Staff without a person record (a secretary from outside the church): the Go live checklist does not ask to link them. */
	staffWithoutPerson: boolean().notNull().default(false),
	/** Large-type display preference. */
	largeType: boolean().notNull().default(false),
	/** Color theme: system (follow the device), light or dark. */
	theme: text().notNull().default('system'),
	/** Google sign-in: off after the user or an administrator disconnects it, until the user connects again. */
	googleAllowed: boolean().notNull().default(true)
});

export const session = pgTable(
	'session',
	{
		id: text().primaryKey(),
		expiresAt: ts().notNull(),
		token: text().notNull().unique(),
		createdAt: created(),
		updatedAt: updated(),
		ipAddress: text(),
		userAgent: text(),
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		/** Last request time, for the per-role idle timeout. */
		lastSeenAt: ts().notNull().defaultNow(),
		/** How this session signed in: password, google or passkey. */
		method: text().notNull().default('password'),
		/** Signed in with Google; the authenticator code is still to come. Nothing else is open until then. */
		secondFactorPending: boolean().notNull().default(false)
	},
	(t) => [index().on(t.userId)]
);

/** A passkey (WebAuthn credential) a user signs in with. Signing in with one that verified the user counts as two-factor. */
export const passkey = pgTable(
	'passkey',
	{
		id: uuid().primaryKey().defaultRandom(),
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		name: text().notNull(),
		credentialId: text().notNull().unique(),
		publicKey: text().notNull(),
		counter: bigint({ mode: 'number' }).notNull().default(0),
		transports: text().array().notNull().default(sql`'{}'::text[]`),
		backedUp: boolean().notNull().default(false),
		createdAt: created(),
		lastUsedAt: ts()
	},
	(t) => [index().on(t.userId)]
);

export const account = pgTable(
	'account',
	{
		id: text().primaryKey(),
		accountId: text().notNull(),
		providerId: text().notNull(),
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		accessToken: text(),
		refreshToken: text(),
		idToken: text(),
		accessTokenExpiresAt: ts(),
		refreshTokenExpiresAt: ts(),
		scope: text(),
		password: text(),
		createdAt: created(),
		updatedAt: updated()
	},
	(t) => [index().on(t.userId)]
);

export const verification = pgTable('verification', {
	id: text().primaryKey(),
	identifier: text().notNull(),
	value: text().notNull(),
	expiresAt: ts().notNull(),
	createdAt: created(),
	updatedAt: updated()
});

export const twoFactor = pgTable(
	'two_factor',
	{
		id: text().primaryKey(),
		secret: text().notNull(),
		backupCodes: text().notNull(),
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		verified: boolean().default(true),
		failedVerificationCount: integer().default(0),
		lockedUntil: ts()
	},
	(t) => [index().on(t.userId), index().on(t.secret)]
);

/** Admin-generated password reset links (used when SMTP is not configured, and by email when it is). */
export const passwordResetToken = pgTable('password_reset_token', {
	id: uuid().primaryKey().defaultRandom(),
	tokenHash: text().notNull().unique(),
	userId: text()
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	createdBy: text(),
	expiresAt: ts().notNull(),
	usedAt: ts(),
	createdAt: created()
});

// ---------------------------------------------------------------------------
// Roles and the audit log
// ---------------------------------------------------------------------------

export const role = pgTable('role', {
	id: uuid().primaryKey().defaultRandom(),
	key: text().notNull().unique(),
	name: text().notNull(),
	description: text(),
	builtin: boolean().notNull().default(false),
	clonedFrom: text(),
	permissions: text().array().notNull().default(sql`'{}'::text[]`),
	idleTimeoutMinutes: integer().notNull().default(120),
	createdAt: created(),
	updatedAt: updated()
});

export const userRole = pgTable(
	'user_role',
	{
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		roleId: uuid()
			.notNull()
			.references(() => role.id, { onDelete: 'restrict' }),
		grantedAt: created(),
		grantedBy: text()
	},
	(t) => [primaryKey({ columns: [t.userId, t.roleId] })]
);

/** Append-only. A trigger rejects UPDATE, DELETE and TRUNCATE. */
export const auditLog = pgTable(
	'audit_log',
	{
		id: bigserial({ mode: 'number' }).primaryKey(),
		at: ts().notNull().defaultNow(),
		userId: text(),
		userName: text(),
		action: text().notNull(),
		entity: text().notNull(),
		entityId: text(),
		before: jsonb(),
		after: jsonb(),
		meta: jsonb(),
		ip: text()
	},
	(t) => [index().on(t.entity, t.entityId), index().on(t.at)]
);

export const setting = pgTable('setting', {
	key: text().primaryKey(),
	value: jsonb().notNull(),
	updatedAt: updated()
});

// ---------------------------------------------------------------------------
// People and households
// ---------------------------------------------------------------------------

export const household = pgTable('household', {
	id: uuid().primaryKey().defaultRandom(),
	demo: demoFlag(),
	name: text().notNull(),
	address1: text(),
	address2: text(),
	city: text(),
	state: text(),
	postalCode: text(),
	homePhone: text(),
	photoKey: text(),
	notes: text(),
	externalRef: text().unique(),
	createdAt: created(),
	updatedAt: updated(),
	deletedAt: ts()
});

export const person = pgTable(
	'person',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		householdId: uuid().references(() => household.id),
		/** head | spouse | child | other */
		householdRole: text().notNull().default('other'),
		firstName: text().notNull(),
		middleName: text(),
		lastName: text().notNull(),
		suffix: text(),
		preferredName: text(),
		birthDate: day(),
		/** male | female, or null */
		gender: text(),
		mobilePhone: text(),
		email: text(),
		/** Address override. When address1 is null the household address is used. */
		address1: text(),
		address2: text(),
		city: text(),
		state: text(),
		postalCode: text(),
		/** Status for people who are not on the roll: attender | visitor | prospect. */
		nonMemberStatus: text().notNull().default('attender'),
		/** A member who lives away (college, military, moved but kept membership). */
		nonResident: boolean().notNull().default(false),
		deceasedDate: day(),
		weddingDate: day(),
		firstVisitDate: day(),
		/**
		 * Current follow-up: who is assigned (a visitation worker, or a visitation team), the next step, and
		 * when it is due. Set by a visit or by Assign. At most one of the two assignees is set.
		 */
		followUpPersonId: uuid().references((): AnyPgColumn => person.id),
		followUpTeamId: uuid().references((): AnyPgColumn => group.id),
		followUpStep: text(),
		followUpDue: day(),
		photoKey: text(),
		/**
		 * A visitation worker: can be assigned visits and sent a visit link. Members and attenders alike.
		 * Someone whose linked user has visitation.log is a worker without this. Being a worker gives no
		 * access to MannaScript.
		 */
		visitationWorker: boolean().notNull().default(false),
		/**
		 * A stand-in made for a user account, not a real person in the church (migration 0019 made one for
		 * each user who held visitation assignments but had no person). Left out of every list of people
		 * (Visitors, follow-up, reports, letters, People, search); shown only on Settings, Users, where
		 * "Link to a real person" merges it into the right person.
		 */
		accountPlaceholder: boolean().notNull().default(false),
		/** Phone and email for visitation messages; blank means the person's own. */
		workerPhone: text(),
		workerEmail: text(),
		/**
		 * An usher: can be given a pass (a phone signed in once by email) that records service head counts.
		 * Gives no access to MannaScript otherwise.
		 */
		usher: boolean().notNull().default(false),
		/**
		 * School grade (0 = kindergarten, 1 to 12) as of the school year starting in schoolGradeYear. The
		 * current grade is computed from these two, so grades move up each school year on their own.
		 */
		schoolGrade: integer(),
		schoolGradeYear: integer(),
		custom: jsonb().notNull().default({}),
		externalRef: text().unique(),
		createdAt: created(),
		updatedAt: updated(),
		deletedAt: ts()
	},
	(t) => [
		index().on(t.lastName, t.firstName),
		index().on(t.householdId),
		check('person_household_role', sql`${t.householdRole} in ('head','spouse','child','other')`),
		check(
			'person_non_member_status',
			sql`${t.nonMemberStatus} in ('attender','visitor','prospect')`
		)
	]
);

/** Which household a person belonged to, and when. Moving a person closes one row and opens another. */
export const householdHistory = pgTable(
	'household_history',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		personId: uuid()
			.notNull()
			.references(() => person.id),
		householdId: uuid()
			.notNull()
			.references(() => household.id),
		role: text().notNull(),
		startDate: day().notNull(),
		endDate: day(),
		createdAt: created()
	},
	(t) => [index().on(t.personId)]
);

/**
 * Person-to-person links. Read as "person is <kind> of related person":
 * spouse, parent, sibling, guardian, grandparent. The inverse (child, ward, grandchild) is derived.
 */
export const relationship = pgTable(
	'relationship',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		personId: uuid()
			.notNull()
			.references(() => person.id),
		relatedPersonId: uuid()
			.notNull()
			.references(() => person.id),
		kind: text().notNull(),
		createdAt: created()
	},
	(t) => [
		index().on(t.personId),
		index().on(t.relatedPersonId),
		uniqueIndex().on(t.personId, t.relatedPersonId, t.kind),
		check(
			'relationship_kind',
			sql`${t.kind} in ('spouse','parent','sibling','guardian','grandparent')`
		)
	]
);

export const customField = pgTable('custom_field', {
	id: uuid().primaryKey().defaultRandom(),
	key: text().notNull().unique(),
	label: text().notNull(),
	/** text | date | boolean | choice */
	type: text().notNull(),
	choices: text().array().notNull().default(sql`'{}'::text[]`),
	sortOrder: integer().notNull().default(0),
	active: boolean().notNull().default(true),
	createdAt: created()
});

// ---------------------------------------------------------------------------
// The church book: membership events, spiritual records, pastoral notes
// ---------------------------------------------------------------------------

export const MEMBERSHIP_EVENT_TYPES = [
	'received_experience_baptism',
	'received_letter',
	'received_statement',
	'received_restored',
	'dismissed_letter',
	'dismissed_death',
	'dismissed_exclusion',
	'dismissed_own_request',
	'letter_requested'
] as const;

export const membershipEvent = pgTable(
	'membership_event',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		personId: uuid()
			.notNull()
			.references(() => person.id),
		type: text().notNull(),
		eventDate: day().notNull(),
		/** Church the letter came from (received by letter) or went to (dismissed by letter). */
		church: text(),
		businessMeetingDate: day(),
		notes: text(),
		createdAt: created(),
		updatedAt: updated(),
		deletedAt: ts()
	},
	(t) => [
		index().on(t.personId, t.eventDate),
		check(
			'membership_event_type',
			sql.raw(
				`type in (${MEMBERSHIP_EVENT_TYPES.map((v) => `'${v}'`).join(',')})`
			)
		)
	]
);

export const spiritualRecord = pgTable(
	'spiritual_record',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		personId: uuid()
			.notNull()
			.references(() => person.id),
		/** salvation | baptism */
		type: text().notNull(),
		eventDate: day(),
		/** Salvation: place (service, visitation, home). Baptism: church. */
		place: text(),
		/** Salvation: who led them to the Lord. Baptism: who baptized them. */
		byWhom: text(),
		/** Baptism at another church (its name is in place). A person is baptized or not; there is no rebaptism. */
		elsewhere: boolean().notNull().default(false),
		notes: text(),
		createdAt: created(),
		updatedAt: updated(),
		deletedAt: ts()
	},
	(t) => [
		index().on(t.personId),
		check('spiritual_record_type', sql`${t.type} in ('salvation','baptism')`)
	]
);

export const VISIT_OUTCOMES = ['visited', 'not_home', 'left_card', 'gospel_presented', 'saved', 'invited', 'prayed_with', 'phone_call'] as const;
/** 'letter' is written only by Letters (a letter counts as a contact); the visit form never offers it. */
export const VISIT_SOURCES = ['visitation_night', 'phone_call', 'church_service', 'bus_route', 'other', 'letter'] as const;

/**
 * A visitation contact with a person (or a whole household). Readable by anyone who can see the
 * person; recorded with visitation.log. A Saved visit links the salvation record it created.
 */
export const visit = pgTable(
	'visit',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		personId: uuid().references(() => person.id),
		householdId: uuid().references(() => household.id),
		visitDate: day().notNull(),
		outcomes: text().array().notNull().default(sql`'{}'::text[]`),
		/** Who went: [{ userId?, personId?, name }] */
		workers: jsonb().notNull().default([]),
		note: text(),
		nextStep: text(),
		nextStepDue: day(),
		/** The follow-up this visit set: a visitation worker or a visitation team (at most one). */
		assignedPersonId: uuid().references((): AnyPgColumn => person.id),
		assignedTeamId: uuid().references((): AnyPgColumn => group.id),
		source: text().notNull().default('visitation_night'),
		/** Saved outcome for someone already saved: a profession of assurance (no second salvation record). */
		assurance: boolean(),
		salvationRecordId: uuid(),
		createdBy: text(),
		createdAt: created(),
		updatedAt: updated(),
		deletedAt: ts()
	},
	(t) => [
		index().on(t.personId, t.visitDate),
		index().on(t.householdId),
		check('visit_target', sql`${t.personId} is not null or ${t.householdId} is not null`),
		check('visit_source', sql.raw(`source in (${VISIT_SOURCES.map((v) => `'${v}'`).join(',')})`))
	]
);

/** Counseling and discipline notes. Pastor only; never exported. */
export const pastoralNote = pgTable('pastoral_note', {
	id: uuid().primaryKey().defaultRandom(),
	demo: demoFlag(),
	personId: uuid()
		.notNull()
		.references(() => person.id),
	body: text().notNull(),
	authorUserId: text(),
	createdAt: created(),
	deletedAt: ts()
});

export const savedList = pgTable('saved_list', {
	id: uuid().primaryKey().defaultRandom(),
	demo: demoFlag(),
	name: text().notNull(),
	ownerUserId: text().notNull(),
	filters: jsonb().notNull(),
	shared: boolean().notNull().default(true),
	createdAt: created()
});

// ---------------------------------------------------------------------------
// Sunday school (stub for phase 1: only what the Teacher permission needs)
// ---------------------------------------------------------------------------

export const GROUP_KINDS = ['class', 'ministry', 'committee', 'team', 'visitation', 'other'] as const;
export const GROUP_ROLES = ['leader', 'assistant', 'member'] as const;

/**
 * A group: a Sunday school class, a ministry (choir, nursery, ushers, bus), a committee or a team.
 * Sunday school classes (the former ss_class rows, with the same ids) are groups of kind "class".
 */
export const group = pgTable(
	'group',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		name: text().notNull(),
		kind: text().notNull().default('other'),
		description: text(),
		meetingDay: text(),
		meetingTime: text(),
		/** Classes take attendance by default; other kinds can switch it on. */
		takesAttendance: boolean().notNull().default(false),
		active: boolean().notNull().default(true),
		/** Sunday school classes only: the department, the class rules used for promotion, and the room. */
		departmentId: uuid().references((): AnyPgColumn => ssDepartment.id),
		ageMin: integer(),
		ageMax: integer(),
		gradeMin: integer(),
		gradeMax: integer(),
		/** male | female, or null for a mixed class. */
		gender: text(),
		room: text(),
		createdAt: created(),
		updatedAt: updated(),
		deletedAt: ts()
	},
	(t) => [
		check('group_kind', sql`${t.kind} in ('class','ministry','committee','team','visitation','other')`),
		check('group_gender', sql`${t.gender} is null or ${t.gender} in ('male','female')`),
		index().on(t.departmentId)
	]
);

/**
 * Who is in a group, and in what role. Leaving end-dates the row (history is kept). A leader can be a
 * person, or a user account not linked to a person (teachers carried over from ss_class_teacher).
 */
export const groupMember = pgTable(
	'group_member',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		groupId: uuid()
			.notNull()
			.references(() => group.id),
		personId: uuid().references(() => person.id),
		userId: text().references(() => user.id),
		role: text().notNull().default('member'),
		/** A substitute teacher: an assistant row whose joinedOn and leftOn are the dates they fill in. */
		substitute: boolean().notNull().default(false),
		joinedOn: day(),
		leftOn: day(),
		createdAt: created()
	},
	(t) => [
		index().on(t.groupId),
		index().on(t.personId),
		check('group_member_who', sql`${t.personId} is not null or ${t.userId} is not null`),
		check('group_member_role', sql`${t.role} in ('leader','assistant','member')`)
	]
);

/** A free-form tag ("shut-in", "needs a ride", "piano"). Unique by key: case and extra spaces do not matter. */
export const tag = pgTable('tag', {
	id: uuid().primaryKey().defaultRandom(),
	demo: demoFlag(),
	name: text().notNull(),
	nameKey: text().notNull().unique(),
	createdAt: created()
});

export const personTag = pgTable(
	'person_tag',
	{
		demo: demoFlag(),
		personId: uuid()
			.notNull()
			.references(() => person.id),
		tagId: uuid()
			.notNull()
			.references(() => tag.id),
		addedBy: text(),
		addedAt: created()
	},
	(t) => [primaryKey({ columns: [t.personId, t.tagId] }), index().on(t.tagId)]
);

export const householdTag = pgTable(
	'household_tag',
	{
		demo: demoFlag(),
		householdId: uuid()
			.notNull()
			.references(() => household.id),
		tagId: uuid()
			.notNull()
			.references(() => tag.id),
		addedBy: text(),
		addedAt: created()
	},
	(t) => [primaryKey({ columns: [t.householdId, t.tagId] }), index().on(t.tagId)]
);

/** One row per person per meeting date for groups that take attendance. */
export const groupAttendance = pgTable(
	'group_attendance',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		groupId: uuid()
			.notNull()
			.references(() => group.id),
		personId: uuid()
			.notNull()
			.references(() => person.id),
		meetingDate: day().notNull(),
		present: boolean().notNull().default(true),
		recordedBy: text(),
		createdAt: created()
	},
	(t) => [uniqueIndex('group_attendance_once').on(t.groupId, t.personId, t.meetingDate), index().on(t.groupId, t.meetingDate)]
);
// ---------------------------------------------------------------------------
// Giving records
// ---------------------------------------------------------------------------

export const givingUnit = pgTable(
	'giving_unit',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		/** household | individual */
		kind: text().notNull(),
		householdId: uuid().references(() => household.id),
		personId: uuid().references(() => person.id),
		/** Name the statement is addressed to, e.g. "John and Mary Smith". */
		name: text().notNull(),
		notes: text(),
		active: boolean().notNull().default(true),
		externalRef: text().unique(),
		createdAt: created(),
		updatedAt: updated(),
		deletedAt: ts()
	},
	(t) => [
		check(
			'giving_unit_kind',
			sql`(${t.kind} = 'household' and ${t.householdId} is not null) or (${t.kind} = 'individual' and ${t.personId} is not null)`
		)
	]
);

/** Envelope number per giving unit per period. end_date null means current. */
export const envelopeAssignment = pgTable(
	'envelope_assignment',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		givingUnitId: uuid()
			.notNull()
			.references(() => givingUnit.id),
		envelopeNumber: text().notNull(),
		startDate: day().notNull(),
		endDate: day(),
		createdAt: created()
	},
	(t) => [
		index().on(t.givingUnitId),
		index().on(t.envelopeNumber),
		uniqueIndex('envelope_current_unique')
			.on(t.envelopeNumber)
			.where(sql`${t.endDate} is null`)
	]
);

export const fund = pgTable(
	'fund',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		name: text().notNull().unique(),
		code: text().unique(),
		deductible: boolean().notNull().default(true),
		active: boolean().notNull().default(true),
		/** The missions fund that faith promise commitments are measured against (at most one). */
		faithPromise: boolean().notNull().default(false),
		sortOrder: integer().notNull().default(0),
		createdAt: created(),
		updatedAt: updated(),
		deletedAt: ts()
	},
	(t) => [uniqueIndex('fund_one_faith_promise').on(t.faithPromise).where(sql`${t.faithPromise} and ${t.deletedAt} is null`)]
);

/** A giving unit's faith promise: its missions commitment for one year. */
export const faithPromise = pgTable(
	'faith_promise',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		givingUnitId: uuid()
			.notNull()
			.references(() => givingUnit.id),
		year: integer().notNull(),
		amountCents: bigint({ mode: 'number' }).notNull(),
		notes: text(),
		createdAt: created(),
		updatedAt: updated()
	},
	(t) => [uniqueIndex('faith_promise_unit_year').on(t.givingUnitId, t.year), index().on(t.year), check('faith_promise_amount', sql`${t.amountCents} > 0`)]
);

/**
 * A bank deposit: closed offerings and direct gifts taken to the bank together. Open while it is being
 * built (items move in and out freely); deposited locks it, with the totals as deposited kept so a later
 * void shows as a difference to explain.
 */
export const deposit = pgTable(
	'deposit',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		depositDate: day().notNull(),
		accountName: text(),
		/** open | deposited */
		status: text().notNull().default('open'),
		bankReference: text(),
		createdBy: text().notNull(),
		depositedBy: text(),
		depositedAt: ts(),
		/** Totals when marked deposited. */
		cashCents: bigint({ mode: 'number' }),
		checkCents: bigint({ mode: 'number' }),
		differenceNote: text(),
		createdAt: created(),
		updatedAt: updated()
	},
	(t) => [index().on(t.depositDate), check('deposit_status', sql`${t.status} in ('open','deposited')`)]
);

/**
 * A count: usually one service. The counter enters the expected cash and check totals first; the batch
 * closes only when the entries match them. Closed batches are locked; only the Treasurer reopens one, with a reason.
 */
export const givingBatch = pgTable(
	'giving_batch',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		batchDate: day().notNull(),
		label: text().notNull(),
		expectedCashCents: bigint({ mode: 'number' }).notNull().default(0),
		expectedCheckCents: bigint({ mode: 'number' }).notNull().default(0),
		/** open | closed */
		status: text().notNull().default('open'),
		openedBy: text().notNull(),
		secondCounterUserId: text(),
		secondCounterName: text(),
		secondSignedAt: ts(),
		closedBy: text(),
		closedAt: ts(),
		reopenCount: integer().notNull().default(0),
		notes: text(),
		/** The bank deposit this closed offering went into (at most one). */
		depositId: uuid().references(() => deposit.id),
		createdAt: created(),
		updatedAt: updated()
	},
	(t) => [index().on(t.batchDate), check('giving_batch_status', sql`${t.status} in ('open','closed')`)]
);

export const contribution = pgTable(
	'contribution',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		/** Null for loose cash and unidentified gifts. */
		givingUnitId: uuid().references(() => givingUnit.id),
		fundId: uuid()
			.notNull()
			.references(() => fund.id),
		giftDate: day().notNull(),
		/** Negative amounts record refunds and corrections carried over from the old system. */
		amountCents: bigint({ mode: 'number' }).notNull(),
		/** cash | check | other | noncash */
		method: text().notNull(),
		/** Check number only. Never a bank account or routing number. */
		checkNumber: text(),
		batchRef: text(),
		/** Where the gift came from: import:servant-keeper, import:csv, ... */
		source: text().notNull(),
		/** Envelope number in use on the gift date, kept so later changes never rewrite history. */
		envelopeNumber: text(),
		noncashDescription: text(),
		/** The donor's own estimate of a noncash gift's value, as a range (the church assigns no value): under_500 | 500_5000 | over_5000. */
		noncashEstimate: text(),
		/**
		 * Goods or services the giver received for the payment (a banquet ticket), with the church's
		 * good-faith estimate of their value. The deductible part is the amount minus the value (IRC 6115, 170(f)(8)).
		 */
		benefitDescription: text(),
		benefitValueCents: bigint({ mode: 'number' }),
		/** The benefit is only a low-cost item bearing the church's name or logo (Rev. Proc. 90-12). */
		benefitToken: boolean().notNull().default(false),
		notes: text(),
		importKey: text().unique(),
		importRunId: uuid(),
		/** The counted batch this gift was entered in (phase 2). Imported history has none. */
		batchId: uuid().references(() => givingBatch.id),
		/** Gifts typed as one entry (one envelope, several funds) share an entry id. */
		entryId: uuid(),
		/** For a direct gift (no offering): the bank deposit it went into (at most one). Offerings carry their own. */
		depositId: uuid().references(() => deposit.id),
		createdAt: created(),
		updatedAt: updated(),
		deletedAt: ts()
	},
	(t) => [
		index().on(t.givingUnitId, t.giftDate),
		index().on(t.fundId, t.giftDate),
		index().on(t.batchId),
		check('contribution_method', sql`${t.method} in ('cash','check','other','noncash')`),
		check('contribution_noncash_estimate', sql`${t.noncashEstimate} is null or ${t.noncashEstimate} in ('under_500','500_5000','over_5000')`),
		check('contribution_benefit', sql`${t.benefitValueCents} is null or (${t.benefitValueCents} >= 0 and ${t.benefitDescription} is not null)`)
	]
);

/**
 * One statement run: every giving unit with deductible gifts in the period. Each statement keeps a
 * snapshot of exactly what was issued, so it can be reprinted as issued even after later corrections.
 */
export const statementRun = pgTable('statement_run', {
	id: uuid().primaryKey().defaultRandom(),
	demo: demoFlag(),
	year: integer().notNull(),
	/** Set for a statement issued to one giver (a run of one); null for a run over every giving unit. */
	givingUnitId: uuid().references(() => givingUnit.id),
	periodStart: day().notNull(),
	periodEnd: day().notNull(),
	/** The wording, church details and signer used, as issued. */
	settings: jsonb().notNull(),
	statementCount: integer().notNull().default(0),
	createdBy: text().notNull(),
	createdAt: created(),
	emailStartedAt: ts(),
	emailFinishedAt: ts()
});

export const statement = pgTable(
	'statement',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		runId: uuid()
			.notNull()
			.references(() => statementRun.id),
		givingUnitId: uuid()
			.notNull()
			.references(() => givingUnit.id),
		name: text().notNull(),
		email: text(),
		/** Gifts, totals and address exactly as printed. */
		data: jsonb().notNull(),
		totalCents: bigint({ mode: 'number' }).notNull(),
		emailedAt: ts(),
		emailError: text(),
		createdAt: created()
	},
	(t) => [index().on(t.runId), index().on(t.givingUnitId)]
);

// ---------------------------------------------------------------------------
// Import bookkeeping (backups are listed from the backup volume, not the database)
// ---------------------------------------------------------------------------

export const importRun = pgTable('import_run', {
	id: uuid().primaryKey().defaultRandom(),
	target: text().notNull(),
	preset: text(),
	fileName: text(),
	fileHash: text(),
	status: text().notNull(),
	counts: jsonb(),
	userId: text(),
	createdAt: created()
});

/**
 * A visit link: one visitation worker's chosen stops, reachable without an account at /v/<token> until it
 * expires or a leader revokes it. Only the SHA-256 of the token is stored.
 */
export const visitLink = pgTable(
	'visit_link',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		tokenHash: text().notNull().unique(),
		/**
		 * The token, encrypted with a key derived from AUTH_SECRET, so a later print can put the same link
		 * on its visit sheets. Lookups use tokenHash only. Null for links made before printing reused them.
		 */
		tokenEnc: text(),
		/** The visitation worker the link is for; null for stops printed with nobody assigned. */
		workerPersonId: uuid().references(() => person.id),
		/** link (made with Send visit link) or print (made when visit sheets were printed). */
		source: text().notNull().default('link'),
		/** The people (stops) the link covers, in the order chosen. */
		personIds: uuid().array().notNull(),
		expiresAt: ts().notNull(),
		revokedAt: ts(),
		createdBy: text().notNull(),
		createdAt: created(),
		/** For auditing opens at most once an hour. */
		lastOpenedAt: ts()
	},
	(t) => [index().on(t.workerPersonId)]
);

/**
 * A visit report sent from a visit link. Pending until a visitation leader approves it (which records the
 * visit), or rejects it. Nothing from a link changes church records before that.
 */
export const visitReport = pgTable(
	'visit_report',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		linkId: uuid()
			.notNull()
			.references(() => visitLink.id),
		personId: uuid()
			.notNull()
			.references(() => person.id),
		/** The link's worker; null for a link with nobody assigned, where reporterName says who reported. */
		workerPersonId: uuid().references(() => person.id),
		reporterName: text(),
		/** What the worker sent: visitDate, outcomes, others, note, nextStep, nextStepDue, ledBy. */
		report: jsonb().notNull(),
		/** pending | approved | rejected */
		status: text().notNull().default('pending'),
		submittedAt: created(),
		reviewedBy: text(),
		reviewedAt: ts(),
		visitId: uuid().references(() => visit.id),
		rejectReason: text()
	},
	(t) => [index().on(t.status), check('visit_report_status', sql`${t.status} in ('pending','approved','rejected')`)]
);

// ---------------------------------------------------------------------------
// MCP: OAuth clients, authorization codes and app tokens (see src/lib/server/mcp)
// ---------------------------------------------------------------------------

/** An MCP client registered itself (OAuth dynamic client registration). Public clients only: no secret. */
export const oauthClient = pgTable('oauth_client', {
	id: uuid().primaryKey().defaultRandom(),
	clientId: text().notNull().unique(),
	name: text().notNull(),
	redirectUris: text().array().notNull(),
	createdAt: created(),
	ip: text()
});

/** A one-time authorization code (10 minutes), stored as its SHA-256, bound to a PKCE challenge. */
export const oauthCode = pgTable('oauth_code', {
	id: uuid().primaryKey().defaultRandom(),
	codeHash: text().notNull().unique(),
	clientId: text().notNull(),
	userId: text()
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	scopes: text().array().notNull(),
	codeChallenge: text().notNull(),
	redirectUri: text().notNull(),
	resource: text(),
	expiresAt: ts().notNull(),
	usedAt: ts(),
	createdAt: created()
});

/**
 * One connected app for one user: an OAuth grant (short-lived access token, rotating refresh token) or a
 * personal access token. Tokens are stored only as SHA-256 hashes. Revoked or expired rows open nothing.
 */
export const appToken = pgTable(
	'app_token',
	{
		id: uuid().primaryKey().defaultRandom(),
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		/** oauth | personal */
		kind: text().notNull(),
		clientId: text(),
		name: text().notNull(),
		scopes: text().array().notNull(),
		accessHash: text().notNull().unique(),
		accessExpiresAt: ts().notNull(),
		refreshHash: text().unique(),
		/** The refresh token before the last rotation: presenting it again revokes the grant (token theft). */
		prevRefreshHash: text(),
		refreshExpiresAt: ts(),
		createdAt: created(),
		lastUsedAt: ts(),
		revokedAt: ts()
	},
	(t) => [index().on(t.userId), check('app_token_kind', sql`${t.kind} in ('oauth','personal')`)]
);

// ---------------------------------------------------------------------------
// Sunday school: departments and the weekly class report (classes are groups of kind "class")
// ---------------------------------------------------------------------------

/** A Sunday school department (Nursery, Beginners, Primary, Juniors, Teens, Adults). */
export const ssDepartment = pgTable(
	'ss_department',
	{
		id: uuid().primaryKey().defaultRandom(),
		name: text().notNull(),
		sortOrder: integer().notNull().default(0),
		/** children | youth | adult. Adult classes are by choice and never promoted. */
		audience: text().notNull(),
		/** The age or grade range used for promotion (grade 0 is kindergarten). Null for Adults. */
		ageMin: integer(),
		ageMax: integer(),
		gradeMin: integer(),
		gradeMax: integer(),
		active: boolean().notNull().default(true),
		createdAt: created(),
		updatedAt: updated()
	},
	(t) => [check('ss_department_audience', sql`${t.audience} in ('children','youth','adult')`)]
);

/**
 * One class's report for one Sunday: the record board numbers. The class offering is for the report only;
 * nothing here creates gifts (the money is counted with the church offering).
 */
export const ssReport = pgTable(
	'ss_report',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		groupId: uuid()
			.notNull()
			.references(() => group.id),
		reportDate: day().notNull(),
		/** Enrolled when the report was submitted (a snapshot, so later roll changes don't rewrite history). */
		enrolled: integer().notNull(),
		present: integer().notNull(),
		visitors: integer().notNull().default(0),
		bibles: integer(),
		offeringCents: bigint({ mode: 'number' }),
		note: text(),
		/** A user id, or null when it came from a pass (then submittedByPersonId and passDeviceId say who). */
		submittedBy: text(),
		submittedByPersonId: uuid().references(() => person.id),
		passDeviceId: uuid().references((): AnyPgColumn => passDevice.id),
		submittedAt: created(),
		editedBy: text(),
		editedByPersonId: uuid().references(() => person.id),
		editedAt: ts()
	},
	(t) => [
		uniqueIndex('ss_report_once').on(t.groupId, t.reportDate),
		index().on(t.reportDate),
		check('ss_report_counts', sql`${t.enrolled} >= 0 and ${t.present} >= 0 and ${t.visitors} >= 0 and coalesce(${t.bibles}, 0) >= 0 and coalesce(${t.offeringCents}, 0) >= 0`)
	]
);

// ---------------------------------------------------------------------------
// Service attendance: a head count per service (not a roll)
// ---------------------------------------------------------------------------

/** A regular church service: Sunday school, Sunday morning, Sunday evening, Wednesday evening. */
export const service = pgTable(
	'service',
	{
		id: uuid().primaryKey().defaultRandom(),
		name: text().notNull(),
		/** 0 = Sunday ... 6 = Saturday. */
		weekday: integer().notNull(),
		/** 24-hour local time, HH:MM. */
		time: text().notNull(),
		/** The Sunday school service: its total comes from the class reports. At most one. */
		sundaySchool: boolean().notNull().default(false),
		active: boolean().notNull().default(true),
		sortOrder: integer().notNull().default(0),
		createdAt: created(),
		updatedAt: updated()
	},
	(t) => [
		check('service_weekday', sql`${t.weekday} between 0 and 6`),
		check('service_time', sql`${t.time} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`),
		uniqueIndex('service_one_sunday_school').on(t.sundaySchool).where(sql`${t.sundaySchool}`)
	]
);

/** The head count for one service (or a special meeting by name) on one date. */
export const serviceCount = pgTable(
	'service_count',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		serviceId: uuid().references(() => service.id),
		/** A special meeting (a revival night, a fellowship) not in the service list. */
		specialName: text(),
		countDate: day().notNull(),
		total: integer().notNull(),
		children: integer(),
		visitors: integer(),
		note: text(),
		/** A user id, or null when it came from a pass (then enteredByPersonId and passDeviceId say who). */
		enteredBy: text(),
		enteredByPersonId: uuid().references(() => person.id),
		passDeviceId: uuid().references((): AnyPgColumn => passDevice.id),
		enteredAt: created(),
		editedBy: text(),
		editedByPersonId: uuid().references(() => person.id),
		editedAt: ts()
	},
	(t) => [
		uniqueIndex('service_count_once').on(t.serviceId, t.countDate).where(sql`${t.serviceId} is not null`),
		uniqueIndex('service_count_special_once').on(t.specialName, t.countDate).where(sql`${t.specialName} is not null`),
		index().on(t.countDate),
		check('service_count_what', sql`(${t.serviceId} is null) <> (${t.specialName} is null)`),
		check('service_count_numbers', sql`${t.total} >= 0 and coalesce(${t.children}, 0) >= 0 and coalesce(${t.visitors}, 0) >= 0`)
	]
);

// ---------------------------------------------------------------------------
// Passes: a phone signed in once by email for an usher or teacher (no user account)
// ---------------------------------------------------------------------------

/**
 * A signed-in phone or tablet for one person. What it can do comes from the person's jobs (usher, class
 * teacher, helper or current substitute), checked on every request. Only the SHA-256 of the token is stored.
 */
export const passDevice = pgTable(
	'pass_device',
	{
		id: uuid().primaryKey().defaultRandom(),
		personId: uuid()
			.notNull()
			.references(() => person.id),
		tokenHash: text().notNull().unique(),
		/** "iPhone, Safari" from the user agent at setup. */
		label: text().notNull(),
		createdAt: created(),
		/** The user id of an administrator who set it up in person, or null when set up from an emailed link. */
		createdBy: text(),
		lastUsedAt: ts(),
		lastIp: text(),
		/** One year from last use. */
		expiresAt: ts().notNull(),
		revokedAt: ts(),
		/** A user id, or 'system' (a third device replaced it, or the person left the church book). */
		revokedBy: text()
	},
	(t) => [index().on(t.personId)]
);

/** A single-use, 15-minute sign-in link for a pass, emailed or shown as a QR code in person. */
export const passLogin = pgTable(
	'pass_login',
	{
		id: uuid().primaryKey().defaultRandom(),
		personId: uuid()
			.notNull()
			.references(() => person.id),
		tokenHash: text().notNull().unique(),
		/** The email it was sent to, or null for an in-person QR code. */
		sentTo: text(),
		/** The administrator who made an in-person QR code. */
		createdBy: text(),
		requestIp: text(),
		createdAt: created(),
		expiresAt: ts().notNull(),
		usedAt: ts(),
		deviceId: uuid().references(() => passDevice.id)
	},
	(t) => [index().on(t.personId), index().on(t.sentTo, t.createdAt), index().on(t.requestIp, t.createdAt)]
);

// ---------------------------------------------------------------------------
// Custom reports (reports.md): a saved report definition, run fresh each time for whoever opens it
// ---------------------------------------------------------------------------

/**
 * A custom report. Filters are the same JSON the list filter bar uses (saved_list.filters), plus relative
 * dates; columns, grouping and sort name only whitelisted fields of the subject. Permissions are checked
 * column by column every time it runs, for whoever runs it. Soft-deleted.
 */
export const report = pgTable(
	'report',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		name: text().notNull(),
		description: text(),
		/** Deleting the user deletes their reports (and so unshares them). */
		ownerUserId: text()
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		/** people | households | gifts | visits | spiritual | attendance */
		subject: text().notNull(),
		filters: jsonb().notNull().default({}),
		/** Column keys in order. */
		columns: text().array().notNull(),
		/** A column key to group by (with counts and sums), or null. */
		groupBy: text(),
		/** { key, dir } or null for the subject's default order. */
		sort: jsonb(),
		/** Role keys it is shared with: those roles see it under Church reports. */
		sharedRoles: text().array().notNull().default(sql`'{}'::text[]`),
		createdAt: created(),
		updatedAt: updated(),
		deletedAt: ts()
	},
	(t) => [
		index().on(t.ownerUserId),
		check('report_subject', sql`${t.subject} in ('people','households','gifts','visits','spiritual','attendance')`)
	]
);

// ---------------------------------------------------------------------------
// Email (emails.md): the sent-mail log, digest opt-outs and pending "you've been assigned" notices
// ---------------------------------------------------------------------------

/**
 * One row per email MannaScript tried to send. Never the body, and never a link: only who, which email,
 * the subject line and how it went. The message itself travels sealed in the pg-boss job until it is sent.
 */
export const emailLog = pgTable(
	'email_log',
	{
		id: uuid().primaryKey().defaultRandom(),
		createdAt: created(),
		/** When it was handed to the mail server (status sent). */
		sentAt: ts(),
		to: text().notNull(),
		/** Which email (a key from src/lib/server/email/catalog.ts). */
		emailKey: text().notNull(),
		subject: text().notNull(),
		/** queued | sent | retrying | failed */
		status: text().notNull().default('queued'),
		attempts: integer().notNull().default(0),
		error: text(),
		/** Who caused it: a user id, or null for the system (digests, backup warnings). */
		causedByUserId: text(),
		causedByName: text(),
		/** The recipient, when known: user:<id> or person:<id>. */
		recipient: text()
	},
	(t) => [index().on(t.createdAt), index().on(t.emailKey, t.createdAt), check('email_log_status', sql`${t.status} in ('queued','sent','retrying','failed')`)]
);

/** A digest someone turned off for themselves (My account, or the unsubscribe link in the email). */
export const emailOptOut = pgTable(
	'email_opt_out',
	{
		/** user:<id> or person:<id> */
		recipient: text().notNull(),
		emailKey: text().notNull(),
		createdAt: created()
	},
	(t) => [primaryKey({ columns: [t.recipient, t.emailKey] })]
);

/** A follow-up assigned to a worker, waiting to be emailed (several within 10 minutes go in one email). */
export const assignmentNotice = pgTable(
	'assignment_notice',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		workerPersonId: uuid()
			.notNull()
			.references(() => person.id),
		personId: uuid()
			.notNull()
			.references(() => person.id),
		step: text(),
		createdAt: created(),
		sentAt: ts()
	},
	(t) => [index().on(t.workerPersonId).where(sql`${t.sentAt} is null`)]
);

// ---------------------------------------------------------------------------
// Letters (letters.md): templates with their history, letters made, and the log
// ---------------------------------------------------------------------------

/**
 * A letter template: plain text with **bold** and fixed {merge_fields}, a closing and a signature. The
 * starting templates carry a kind (first_visit, missed_you, invited, plain); the church's own have none.
 * Plain letter can't be deleted. Every change adds a row to letter_template_version. Soft-deleted.
 */
export const letterTemplate = pgTable(
	'letter_template',
	{
		id: uuid().primaryKey().defaultRandom(),
		kind: text(),
		name: text().notNull(),
		body: text().notNull().default(''),
		closing: text().notNull().default('In Christ,'),
		signatureName: text().notNull().default(''),
		signatureTitle: text().notNull().default(''),
		/** A PNG of a signature (photos/letters/<key>.png), shown only on letters. */
		signatureKey: text(),
		allowEmail: boolean().notNull().default(false),
		version: integer().notNull().default(1),
		createdAt: created(),
		updatedAt: updated(),
		deletedAt: ts()
	},
	(t) => [uniqueIndex('letter_template_kind').on(t.kind).where(sql`${t.kind} is not null`)]
);

/** Each version of a template as it was, so a letter in the log knows which wording was sent. */
export const letterTemplateVersion = pgTable(
	'letter_template_version',
	{
		templateId: uuid()
			.notNull()
			.references(() => letterTemplate.id),
		version: integer().notNull(),
		name: text().notNull(),
		body: text().notNull(),
		closing: text().notNull(),
		signatureName: text().notNull(),
		signatureTitle: text().notNull(),
		signatureKey: text(),
		allowEmail: boolean().notNull(),
		createdAt: created(),
		createdBy: text(),
		createdByName: text()
	},
	(t) => [primaryKey({ columns: [t.templateId, t.version] })]
);

/**
 * Letters asked for at once: a template version, the people, one letter per household or per person, a
 * note, a P.S. and the event fields. A one-off whose wording was changed carries that text in body. The
 * letters are logged when the PDF is first made (doneAt), or when one is emailed. The PDF is never stored.
 */
export const letterBatch = pgTable(
	'letter_batch',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		templateId: uuid()
			.notNull()
			.references(() => letterTemplate.id),
		templateVersion: integer().notNull(),
		/** household | person */
		per: text().notNull().default('household'),
		personIds: uuid().array().notNull(),
		note: text(),
		ps: text(),
		/** { name, date, time, place } for templates with event fields. */
		event: jsonb().notNull().default({}),
		body: text(),
		/** Where it was made: person, household, visitors, members, list, report, follow_up, sunday_school, mcp */
		source: text().notNull().default('person'),
		createdBy: text().notNull(),
		createdByName: text(),
		createdAt: created(),
		doneAt: ts()
	},
	(t) => [check('letter_batch_per', sql`${t.per} in ('household','person')`)]
);

/** One row per letter made: who it went to, how, by whom, and the final text of an edited one-off. */
export const letterLog = pgTable(
	'letter_log',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		batchId: uuid()
			.notNull()
			.references(() => letterBatch.id),
		templateId: uuid()
			.notNull()
			.references(() => letterTemplate.id),
		templateVersion: integer().notNull(),
		/** A letter to one person, or to a household (then householdId is set and personIds are the people it greeted). */
		personId: uuid().references(() => person.id),
		householdId: uuid().references(() => household.id),
		personIds: uuid().array().notNull(),
		/** printed | emailed */
		method: text().notNull(),
		note: text(),
		ps: text(),
		event: jsonb().notNull().default({}),
		finalText: text(),
		/**
		 * The values the letter was made with (greeting, address block, merged fields), so a letter made before
		 * PDFs were kept can be rebuilt exactly even after the person's details change.
		 */
		merged: jsonb(),
		/** The contact this letter counts as for follow-up (a visit row with source letter). */
		visitId: uuid().references(() => visit.id),
		createdBy: text().notNull(),
		createdByName: text(),
		createdAt: created()
	},
	(t) => [
		index().on(t.personId),
		index().on(t.householdId),
		index().on(t.batchId),
		check('letter_log_method', sql`${t.method} in ('printed','emailed')`),
		check('letter_log_target', sql`${t.personId} is not null or ${t.householdId} is not null`)
	]
);

// ---------------------------------------------------------------------------
// Documents and storage
// ---------------------------------------------------------------------------

/**
 * A file kept on a person or a household: an upload, or a letter MannaScript made (source letter or
 * letter_of_transfer, linked to its letter log entry). The bytes live in the storage layer
 * (src/lib/server/storage.ts) under storageKey, a random id, never the uploaded name. Visibility:
 * people (people.view), leaders (documents.leaders) or pastor (pastoral.view). Deleting is soft, with a
 * reason; the file is purged 30 days later (purgedAt).
 */
export const document = pgTable(
	'document',
	{
		id: uuid().primaryKey().defaultRandom(),
		demo: demoFlag(),
		personId: uuid().references(() => person.id),
		householdId: uuid().references(() => household.id),
		title: text().notNull(),
		category: text().notNull(),
		originalName: text().notNull(),
		contentType: text().notNull(),
		size: bigint({ mode: 'number' }).notNull(),
		sha256: text().notNull(),
		storageKey: text().notNull().unique(),
		/** upload | letter | letter_of_transfer */
		source: text().notNull().default('upload'),
		letterLogId: uuid().references(() => letterLog.id),
		/** people | leaders | pastor */
		visibility: text().notNull().default('people'),
		uploadedBy: text(),
		uploadedByName: text(),
		createdAt: created(),
		deletedAt: ts(),
		deletedBy: text(),
		deleteReason: text(),
		purgedAt: ts()
	},
	(t) => [
		index().on(t.personId),
		index().on(t.householdId),
		index().on(t.letterLogId),
		check('document_source', sql`${t.source} in ('upload','letter','letter_of_transfer')`),
		check('document_visibility', sql`${t.visibility} in ('people','leaders','pastor')`),
		check('document_target', sql`${t.personId} is not null or ${t.householdId} is not null`)
	]
);

/**
 * One row a day from the nightly storage job: database, documents, photos, backups, off-site copies and
 * disk, so the Storage page and its growth chart do not scan everything on each visit. values holds the
 * numbers (bytes and counts) and whatever detail the page shows, such as documents by category.
 */
export const storageStat = pgTable('storage_stat', {
	day: date().primaryKey(),
	values: jsonb().notNull(),
	createdAt: created()
});
