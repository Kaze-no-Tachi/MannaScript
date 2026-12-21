/**
 * Account placeholders: people made only to stand in for a user account (migration 0019 made one for
 * each user who held visitation assignments but had no person). They are left out of every list of
 * people and shown only on Settings, Users, where "Link to a real person" merges the placeholder into
 * the person the user really is: everything that points at the placeholder moves to that person, the
 * user is linked to them, and the placeholder is deleted. Audited.
 */
import { error } from '@sveltejs/kit';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';

const input = z.object({ personId: z.string().uuid('Choose the person this account belongs to.') });

/** Every column that points at a person, moved from the placeholder to the real person (the unique ones are handled first). */
const PLAIN_MOVES: [string, string][] = [
	['person', 'follow_up_person_id'],
	['visit', 'person_id'],
	['visit', 'assigned_person_id'],
	['visit_link', 'worker_person_id'],
	['visit_report', 'person_id'],
	['visit_report', 'worker_person_id'],
	['assignment_notice', 'worker_person_id'],
	['assignment_notice', 'person_id'],
	['group_member', 'person_id'],
	['household_history', 'person_id'],
	['membership_event', 'person_id'],
	['spiritual_record', 'person_id'],
	['pastoral_note', 'person_id'],
	['giving_unit', 'person_id'],
	['ss_report', 'submitted_by_person_id'],
	['ss_report', 'edited_by_person_id'],
	['service_count', 'entered_by_person_id'],
	['service_count', 'edited_by_person_id'],
	['pass_device', 'person_id'],
	['pass_login', 'person_id'],
	['letter_log', 'person_id'],
	['document', 'person_id']
];

export async function linkRealPerson(actor: Actor | null, userId: string, raw: unknown) {
	const a = requireAny(actor, 'admin.users');
	const { personId: target } = input.parse(raw);
	const [u] = await db.select().from(schema.user).where(and(eq(schema.user.id, userId), isNull(schema.user.deletedAt)));
	if (!u) error(404, 'User not found.');
	const placeholderId = u.personId;
	const [ph] = placeholderId ? await db.select().from(schema.person).where(eq(schema.person.id, placeholderId)) : [];
	if (!ph || !ph.accountPlaceholder || ph.deletedAt) error(400, "This account's person is not a placeholder.");
	if (target === ph.id) error(400, 'Choose the real person, not the placeholder.');
	const [real] = await db.select().from(schema.person).where(and(eq(schema.person.id, target), isNull(schema.person.deletedAt)));
	if (!real) error(404, 'Person not found.');
	if (real.accountPlaceholder) error(400, 'That is another account placeholder. Choose a real person.');
	const [other] = await db.select({ name: schema.user.name }).from(schema.user).where(and(eq(schema.user.personId, target), ne(schema.user.id, userId), isNull(schema.user.deletedAt)));
	if (other) error(409, `That person is already linked to ${other.name}'s account.`);

	const P = ph.id;
	const T = real.id;
	const placeholderName = `${ph.firstName} ${ph.lastName}`;
	const realName = `${real.preferredName ?? real.firstName} ${real.lastName}`;
	return db.transaction(async (tx) => {
		const moved: Record<string, number> = {};
		const count = (key: string, n: number | null | undefined) => {
			if (n) moved[key] = (moved[key] ?? 0) + n;
		};
		// The ones with unique keys: drop what the real person already has, then move the rest.
		await tx.execute(sql`delete from person_tag pt where pt.person_id = ${P} and exists (select 1 from person_tag t where t.person_id = ${T} and t.tag_id = pt.tag_id)`);
		count('person_tag.person_id', (await tx.execute(sql`update person_tag set person_id = ${T} where person_id = ${P}`)).rowCount);
		await tx.execute(sql`delete from group_attendance ga where ga.person_id = ${P} and exists (select 1 from group_attendance g where g.person_id = ${T} and g.group_id = ga.group_id and g.meeting_date = ga.meeting_date)`);
		count('group_attendance.person_id', (await tx.execute(sql`update group_attendance set person_id = ${T} where person_id = ${P}`)).rowCount);
		await tx.execute(sql`delete from relationship where (person_id = ${P} and related_person_id = ${T}) or (person_id = ${T} and related_person_id = ${P})`);
		await tx.execute(sql`delete from relationship r where r.person_id = ${P} and exists (select 1 from relationship x where x.person_id = ${T} and x.related_person_id = r.related_person_id and x.kind = r.kind)`);
		await tx.execute(sql`delete from relationship r where r.related_person_id = ${P} and exists (select 1 from relationship x where x.related_person_id = ${T} and x.person_id = r.person_id and x.kind = r.kind)`);
		count('relationship.person_id', (await tx.execute(sql`update relationship set person_id = ${T} where person_id = ${P}`)).rowCount);
		count('relationship.related_person_id', (await tx.execute(sql`update relationship set related_person_id = ${T} where related_person_id = ${P}`)).rowCount);
		// An active membership the real person already has in the same group is kept once.
		await tx.execute(sql`delete from group_member gm where gm.person_id = ${P} and gm.left_on is null and exists (select 1 from group_member g where g.person_id = ${T} and g.group_id = gm.group_id and g.left_on is null)`);
		for (const [table, column] of PLAIN_MOVES) {
			count(`${table}.${column}`, (await tx.execute(sql`update ${sql.identifier(table)} set ${sql.identifier(column)} = ${T} where ${sql.identifier(column)} = ${P}`)).rowCount);
		}
		// Who went on a visit ([{ personId, name }]), and the people a letter was for.
		count(
			'visit.workers',
			(
				await tx.execute(sql`update visit set workers = (select jsonb_agg(case when w->>'personId' = ${P} then jsonb_set(w, '{personId}', to_jsonb(${T}::text)) else w end) from jsonb_array_elements(workers) w)
					where workers @> jsonb_build_array(jsonb_build_object('personId', ${P}::text))`)
			).rowCount
		);
		count('visit_link.person_ids', (await tx.execute(sql`update visit_link set person_ids = array_replace(person_ids, ${P}::uuid, ${T}::uuid) where ${P}::uuid = any(person_ids)`)).rowCount);
		count('letter_batch.person_ids', (await tx.execute(sql`update letter_batch set person_ids = array_replace(person_ids, ${P}::uuid, ${T}::uuid) where ${P}::uuid = any(person_ids)`)).rowCount);
		count('letter_log.person_ids', (await tx.execute(sql`update letter_log set person_ids = array_replace(person_ids, ${P}::uuid, ${T}::uuid) where ${P}::uuid = any(person_ids)`)).rowCount);
		// The real person takes over the visitation details the placeholder carried.
		await tx
			.update(schema.person)
			.set({ visitationWorker: real.visitationWorker || ph.visitationWorker, workerPhone: real.workerPhone ?? ph.workerPhone, workerEmail: real.workerEmail ?? ph.workerEmail, updatedAt: new Date() })
			.where(eq(schema.person.id, T));
		await tx.update(schema.user).set({ personId: T, updatedAt: new Date() }).where(eq(schema.user.id, userId));
		await tx.update(schema.person).set({ deletedAt: new Date(), updatedAt: new Date() }).where(eq(schema.person.id, P));
		await audit(tx, a, {
			action: 'merge',
			entity: 'person',
			entityId: P,
			before: { id: P, name: placeholderName, accountPlaceholder: true },
			after: { mergedInto: T, name: realName },
			// One row for the whole change: the user now linked to the real person is in meta.
			meta: { reason: 'account placeholder linked to the real person', userId, userName: u.name, userPersonBefore: P, userPersonAfter: T, moved }
		});
		return { userId, personId: T, name: realName, moved };
	});
}
