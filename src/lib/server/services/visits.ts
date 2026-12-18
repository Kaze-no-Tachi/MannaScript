/**
 * Visitation records. Anyone who can see a person reads their visits; recording needs visitation.log.
 * A visit can be with one person or a whole household. Recording "Saved" writes the salvation record in
 * the same transaction (never a second one: for someone already saved it is a profession of assurance).
 * Each visit also sets the person's current follow-up (assignee, next step, due date).
 */
import { error } from '@sveltejs/kit';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { requireAny, requirePersonVisible, type Actor } from '../actor';
import { isoDate, optDate, optText, today } from './common';
import { OUTCOMES, SOURCES } from '$lib/visitation';

const workerSchema = z.object({ userId: z.string().optional(), personId: z.string().uuid().optional(), name: z.string().trim().max(120).optional() });

export const visitSchema = z
	.object({
		personId: z.string().uuid().optional(),
		householdId: z.string().uuid().optional(),
		visitDate: isoDate.optional(),
		outcomes: z.array(z.enum(OUTCOMES)).min(1, 'Tick at least one outcome.').max(OUTCOMES.length),
		workers: z.array(workerSchema).max(12).default([]),
		note: optText(4000),
		nextStep: optText(300),
		nextStepDue: optDate,
		assignedTo: z.preprocess((v) => (v === '' ? null : v), z.string().nullable().optional()),
		source: z.enum(SOURCES).default('visitation_night'),
		/** Saved: where (defaults to "Visitation") and who led them to the Lord (defaults to the first who went). */
		savedPlace: optText(200),
		ledBy: optText(120),
		/** Saved, for someone who already has a salvation record: is this a profession of assurance? */
		assurance: z.boolean().optional()
	})
	.refine((v) => v.personId || v.householdId, { message: 'Choose the person or household.', path: ['personId'] })
	.refine((v) => !v.outcomes.includes('saved') || v.personId, { message: 'Saved is recorded for one person. Choose the person.', path: ['personId'] });

async function resolveWorkers(q: Q, actor: Actor, workers: z.infer<typeof workerSchema>[]) {
	const list = workers.length ? workers : [{ userId: actor.userId }];
	const userIds = list.map((w) => w.userId).filter((x): x is string => Boolean(x));
	const users = userIds.length ? await q.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, userIds)) : [];
	return list.map((w) => {
		if (w.userId) {
			const u = users.find((x) => x.id === w.userId);
			if (!u) error(400, 'One of the people who went is not a user.');
			return { userId: u.id, name: u.name };
		}
		if (!w.name) error(400, 'Give the name of each person who went.');
		return { personId: w.personId ?? null, name: w.name };
	});
}

async function checkAssignee(q: Q, userId: string | null | undefined) {
	if (!userId) return;
	const [u] = await q.select({ id: schema.user.id, active: schema.user.active }).from(schema.user).where(eq(schema.user.id, userId));
	if (!u || !u.active) error(400, 'Assign the follow-up to an active user.');
}

export async function createVisit(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'visitation.log');
	const d = visitSchema.parse(input);
	return db.transaction(async (tx) => {
		let personId: string | null = null;
		let householdId = d.householdId ?? null;
		if (d.personId) {
			const [p] = await tx.select().from(schema.person).where(and(eq(schema.person.id, d.personId), isNull(schema.person.deletedAt)));
			if (!p) error(404, 'Person not found.');
			personId = p.id;
			householdId = householdId ?? null;
		} else if (householdId) {
			const [h] = await tx.select({ id: schema.household.id }).from(schema.household).where(and(eq(schema.household.id, householdId), isNull(schema.household.deletedAt)));
			if (!h) error(404, 'Household not found.');
		}
		await checkAssignee(tx, d.assignedTo);
		const workers = await resolveWorkers(tx, a, d.workers);
		const visitDate = d.visitDate ?? today();

		let salvation = null;
		let assurance: boolean | null = null;
		if (d.outcomes.includes('saved') && personId) {
			const [existing] = await tx
				.select({ id: schema.spiritualRecord.id })
				.from(schema.spiritualRecord)
				.where(and(eq(schema.spiritualRecord.personId, personId), eq(schema.spiritualRecord.type, 'salvation'), isNull(schema.spiritualRecord.deletedAt)));
			if (existing) {
				assurance = d.assurance ?? true;
			} else {
				[salvation] = await tx
					.insert(schema.spiritualRecord)
					.values({ personId, type: 'salvation', eventDate: visitDate, place: d.savedPlace ?? 'Visitation', byWhom: d.ledBy ?? workers[0]?.name ?? null })
					.returning();
				await audit(tx, a, { action: 'create', entity: 'spiritual_record', entityId: salvation.id, after: salvation, meta: { personId, fromVisit: true } });
			}
		}

		const [row] = await tx
			.insert(schema.visit)
			.values({
				personId,
				householdId: personId ? null : householdId,
				visitDate,
				outcomes: d.outcomes,
				workers,
				note: d.note,
				nextStep: d.nextStep,
				nextStepDue: d.nextStepDue,
				assignedTo: d.assignedTo ?? null,
				source: d.source,
				assurance,
				salvationRecordId: salvation?.id ?? null,
				createdBy: a.userId
			})
			.returning();
		const followUp = { followUpUserId: d.assignedTo ?? null, followUpStep: d.nextStep ?? null, followUpDue: d.nextStepDue ?? null };
		if (personId) {
			await tx.update(schema.person).set(followUp).where(eq(schema.person.id, personId));
		} else if (householdId) {
			await tx.update(schema.person).set(followUp).where(and(eq(schema.person.householdId, householdId), isNull(schema.person.deletedAt), inArray(schema.person.householdRole, ['head', 'spouse'])));
		}
		await audit(tx, a, { action: 'create', entity: 'visit', entityId: row.id, after: row, meta: { personId, householdId, followUp } });
		return { visit: row, salvation };
	});
}

export const visitPatchSchema = z.object({
	visitDate: isoDate.optional(),
	outcomes: z.array(z.enum(OUTCOMES)).min(1, 'Tick at least one outcome.').optional(),
	note: optText(4000),
	nextStep: optText(300),
	nextStepDue: optDate,
	assignedTo: z.preprocess((v) => (v === '' ? null : v), z.string().nullable().optional()),
	source: z.enum(SOURCES).optional()
});

async function loadVisit(q: Q, id: string) {
	if (!z.string().uuid().safeParse(id).success) error(404, 'Visit not found.');
	const [v] = await q.select().from(schema.visit).where(and(eq(schema.visit.id, id), isNull(schema.visit.deletedAt)));
	if (!v) error(404, 'Visit not found.');
	return v;
}

export async function updateVisit(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'visitation.log');
	return db.transaction(async (tx) => {
		const before = await loadVisit(tx, id);
		const d = visitPatchSchema.parse(input);
		if (d.outcomes && d.outcomes.includes('saved') !== before.outcomes.includes('saved')) {
			error(400, 'Saved cannot be added to or taken off a recorded visit. Record a new visit, or ask the clerk to correct the salvation record.');
		}
		await checkAssignee(tx, d.assignedTo);
		const [after] = await tx.update(schema.visit).set({ ...d, updatedAt: new Date() }).where(eq(schema.visit.id, id)).returning();
		await audit(tx, a, { action: 'update', entity: 'visit', entityId: id, before, after });
		return after;
	});
}

export async function deleteVisit(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'visitation.log');
	return db.transaction(async (tx) => {
		const before = await loadVisit(tx, id);
		const [after] = await tx.update(schema.visit).set({ deletedAt: new Date() }).where(eq(schema.visit.id, id)).returning();
		await audit(tx, a, { action: 'delete', entity: 'visit', entityId: id, before, after });
		return { ok: true };
	});
}

/** A person's visits, and visits to their household, newest first. */
export async function listVisits(actor: Actor | null, personId: string) {
	await requirePersonVisible(actor, personId);
	const [p] = await db.select({ householdId: schema.person.householdId }).from(schema.person).where(eq(schema.person.id, personId));
	const rows = await db
		.select()
		.from(schema.visit)
		.where(and(isNull(schema.visit.deletedAt), p?.householdId ? or(eq(schema.visit.personId, personId), eq(schema.visit.householdId, p.householdId)) : eq(schema.visit.personId, personId)))
		.orderBy(desc(schema.visit.visitDate), desc(schema.visit.createdAt));
	const ids = [...new Set(rows.map((r) => r.assignedTo).filter((x): x is string => Boolean(x)))];
	const users = ids.length ? await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, ids)) : [];
	return rows.map((r) => ({ ...r, assignedToName: users.find((u) => u.id === r.assignedTo)?.name ?? null, householdVisit: r.personId === null }));
}

export const followUpSchema = z.object({
	assignedTo: z.preprocess((v) => (v === '' ? null : v), z.string().nullable().optional()),
	nextStep: optText(300),
	nextStepDue: optDate
});

/** Assign (or change) a person's follow-up without recording a visit. */
export async function setFollowUp(actor: Actor | null, personId: string, input: unknown) {
	const a = requireAny(actor, 'visitation.log');
	return db.transaction(async (tx) => {
		const [p] = await tx.select().from(schema.person).where(and(eq(schema.person.id, personId), isNull(schema.person.deletedAt)));
		if (!p) error(404, 'Person not found.');
		const d = followUpSchema.parse(input);
		await checkAssignee(tx, d.assignedTo);
		const before = { followUpUserId: p.followUpUserId, followUpStep: p.followUpStep, followUpDue: p.followUpDue };
		const after = {
			followUpUserId: d.assignedTo === undefined ? p.followUpUserId : d.assignedTo,
			followUpStep: d.nextStep === undefined ? p.followUpStep : d.nextStep,
			followUpDue: d.nextStepDue === undefined ? p.followUpDue : d.nextStepDue
		};
		await tx.update(schema.person).set(after).where(eq(schema.person.id, personId));
		await audit(tx, a, { action: 'update', entity: 'follow_up', entityId: personId, before, after });
		return after;
	});
}

/** Users who can go on visitation: for "who went" and "assigned to" pickers. */
export async function visitationWorkers(actor: Actor | null) {
	requireAny(actor, 'visitation.log', 'people.view');
	const rows = await db.execute<{ id: string; name: string }>(sql`
		select distinct u.id, u.name from "user" u join user_role ur on ur.user_id = u.id join role r on r.id = ur.role_id
		where u.active and 'visitation.log' = any(r.permissions) order by u.name`);
	return rows.rows;
}
