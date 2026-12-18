/**
 * The church book: membership events (received and dismissed), spiritual records and pastoral notes.
 * Wording follows the Baptist church book; do not modernize the labels.
 */
import { error } from '@sveltejs/kit';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { MEMBERSHIP_EVENT_TYPES } from '../db/schema';
import { audit } from '../audit';
import { requireAny, requirePersonVisible, type Actor } from '../actor';
import { optDate, optText, isoDate } from './common';
import { EVENT_LABEL } from '$lib/churchbook';

// ---------------------------------------------------------------------------
// Membership events
// ---------------------------------------------------------------------------

export const eventSchema = z.object({
	type: z.enum(MEMBERSHIP_EVENT_TYPES),
	eventDate: isoDate,
	church: optText(200),
	businessMeetingDate: optDate,
	notes: optText(2000)
});

function fmt(d: string) {
	const [y, m, day] = d.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/**
 * The roll is computed from events, so they must make sense in date order:
 * received only when not on the roll, dismissed only when on it, restored only after a dismissal.
 */
export async function validateTimeline(q: Q, personId: string) {
	const events = await q
		.select()
		.from(schema.membershipEvent)
		.where(and(eq(schema.membershipEvent.personId, personId), isNull(schema.membershipEvent.deletedAt)))
		.orderBy(asc(schema.membershipEvent.eventDate), asc(schema.membershipEvent.createdAt));
	let onRoll = false;
	let everDismissed = false;
	for (const e of events) {
		if (e.type === 'letter_requested') continue;
		if (e.type.startsWith('received_')) {
			if (onRoll) error(422, `Already on the roll on ${fmt(e.eventDate)}. Record a dismissal before receiving them again.`);
			if (e.type === 'received_restored' && !everDismissed) error(422, `"Restored" is for someone who was dismissed earlier. Nothing is dismissed before ${fmt(e.eventDate)}.`);
			onRoll = true;
		} else {
			if (!onRoll) error(422, `Not on the roll on ${fmt(e.eventDate)}, so they cannot be dismissed then.`);
			onRoll = false;
			everDismissed = true;
		}
	}
}

async function requireLivePerson(q: Q, personId: string) {
	const [p] = await q.select({ id: schema.person.id }).from(schema.person).where(and(eq(schema.person.id, personId), isNull(schema.person.deletedAt)));
	if (!p) error(404, 'Person not found.');
}

export async function listEvents(actor: Actor | null, personId: string) {
	await requirePersonVisible(actor, personId);
	return db
		.select()
		.from(schema.membershipEvent)
		.where(and(eq(schema.membershipEvent.personId, personId), isNull(schema.membershipEvent.deletedAt)))
		.orderBy(desc(schema.membershipEvent.eventDate), desc(schema.membershipEvent.createdAt));
}

export async function createEvent(actor: Actor | null, personId: string, input: unknown) {
	const a = requireAny(actor, 'people.edit');
	const data = eventSchema.parse(input);
	return db.transaction(async (tx) => {
		await requireLivePerson(tx, personId);
		const [row] = await tx.insert(schema.membershipEvent).values({ ...data, personId }).returning();
		await validateTimeline(tx, personId);
		await audit(tx, a, { action: 'create', entity: 'membership_event', entityId: row.id, after: row, meta: { personId, label: EVENT_LABEL[row.type] } });
		return row;
	});
}

export async function updateEvent(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'people.edit');
	const data = eventSchema.partial().parse(input);
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.membershipEvent).where(and(eq(schema.membershipEvent.id, id), isNull(schema.membershipEvent.deletedAt)));
		if (!before) error(404, 'Event not found.');
		const [after] = await tx.update(schema.membershipEvent).set({ ...data, updatedAt: new Date() }).where(eq(schema.membershipEvent.id, id)).returning();
		await validateTimeline(tx, before.personId);
		await audit(tx, a, { action: 'update', entity: 'membership_event', entityId: id, before, after, meta: { personId: before.personId } });
		return after;
	});
}

export async function deleteEvent(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'people.edit');
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.membershipEvent).where(and(eq(schema.membershipEvent.id, id), isNull(schema.membershipEvent.deletedAt)));
		if (!before) error(404, 'Event not found.');
		const [after] = await tx.update(schema.membershipEvent).set({ deletedAt: new Date() }).where(eq(schema.membershipEvent.id, id)).returning();
		await validateTimeline(tx, before.personId);
		await audit(tx, a, { action: 'delete', entity: 'membership_event', entityId: id, before, after, meta: { personId: before.personId } });
		return { ok: true };
	});
}

// ---------------------------------------------------------------------------
// Spiritual records
// ---------------------------------------------------------------------------

export const spiritualSchema = z.object({
	type: z.enum(['salvation', 'baptism']),
	eventDate: optDate,
	place: optText(200),
	byWhom: optText(200),
	elsewhere: z.boolean().optional(),
	/** Baptism elsewhere only: accepted, or needs baptism here. Defaults to accepted when received by letter. */
	accepted: z.boolean().nullable().optional(),
	notes: optText(2000)
});

/** A baptism at another church is accepted by default when the person was received by letter (a church of like faith). */
export async function defaultAccepted(q: Q, personId: string) {
	const [r] = await q
		.select({ id: schema.membershipEvent.id })
		.from(schema.membershipEvent)
		.where(and(eq(schema.membershipEvent.personId, personId), eq(schema.membershipEvent.type, 'received_letter'), isNull(schema.membershipEvent.deletedAt)));
	return Boolean(r);
}

export async function listSpiritualForPerson(actor: Actor | null, personId: string) {
	requireAny(actor, 'spiritual.view');
	return db
		.select()
		.from(schema.spiritualRecord)
		.where(and(eq(schema.spiritualRecord.personId, personId), isNull(schema.spiritualRecord.deletedAt)))
		.orderBy(desc(schema.spiritualRecord.eventDate));
}

export async function createSpiritual(actor: Actor | null, personId: string, input: unknown) {
	const a = requireAny(actor, 'spiritual.edit');
	const data = spiritualSchema.parse(input);
	return db.transaction(async (tx) => {
		await requireLivePerson(tx, personId);
		const elsewhere = data.type === 'baptism' ? Boolean(data.elsewhere) : false;
		const accepted = elsewhere ? (data.accepted ?? (await defaultAccepted(tx, personId))) : null;
		const [row] = await tx
			.insert(schema.spiritualRecord)
			.values({ ...data, elsewhere, accepted, personId })
			.returning();
		await audit(tx, a, { action: 'create', entity: 'spiritual_record', entityId: row.id, after: row, meta: { personId } });
		return row;
	});
}

export async function updateSpiritual(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'spiritual.edit');
	const data = spiritualSchema.partial().parse(input);
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.spiritualRecord).where(and(eq(schema.spiritualRecord.id, id), isNull(schema.spiritualRecord.deletedAt)));
		if (!before) error(404, 'Record not found.');
		const patch: Record<string, unknown> = { ...data };
		const elsewhere = data.elsewhere ?? before.elsewhere;
		if (before.type !== 'baptism' || !elsewhere) patch.accepted = null;
		else if (data.accepted === undefined && before.accepted === null) patch.accepted = await defaultAccepted(tx, before.personId);
		const [after] = await tx.update(schema.spiritualRecord).set({ ...patch, updatedAt: new Date() }).where(eq(schema.spiritualRecord.id, id)).returning();
		await audit(tx, a, { action: 'update', entity: 'spiritual_record', entityId: id, before, after, meta: { personId: before.personId } });
		return after;
	});
}

export async function deleteSpiritual(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'spiritual.edit');
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.spiritualRecord).where(and(eq(schema.spiritualRecord.id, id), isNull(schema.spiritualRecord.deletedAt)));
		if (!before) error(404, 'Record not found.');
		const [after] = await tx.update(schema.spiritualRecord).set({ deletedAt: new Date() }).where(eq(schema.spiritualRecord.id, id)).returning();
		await audit(tx, a, { action: 'delete', entity: 'spiritual_record', entityId: id, before, after, meta: { personId: before.personId } });
		return { ok: true };
	});
}

// ---------------------------------------------------------------------------
// Pastoral notes (Pastor only; never exported)
// ---------------------------------------------------------------------------

export async function listPastoralNotes(actor: Actor | null, personId: string) {
	requireAny(actor, 'pastoral.view');
	return db
		.select()
		.from(schema.pastoralNote)
		.where(and(eq(schema.pastoralNote.personId, personId), isNull(schema.pastoralNote.deletedAt)))
		.orderBy(desc(schema.pastoralNote.createdAt));
}

export async function createPastoralNote(actor: Actor | null, personId: string, input: unknown) {
	const a = requireAny(actor, 'pastoral.edit');
	const { body } = z.object({ body: z.string().trim().min(1).max(10000) }).parse(input);
	return db.transaction(async (tx) => {
		await requireLivePerson(tx, personId);
		const [row] = await tx.insert(schema.pastoralNote).values({ personId, body, authorUserId: a.userId }).returning();
		await audit(tx, a, { action: 'create', entity: 'pastoral_note', entityId: row.id, after: row, meta: { personId } });
		return row;
	});
}

export async function deletePastoralNote(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'pastoral.edit');
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.pastoralNote).where(and(eq(schema.pastoralNote.id, id), isNull(schema.pastoralNote.deletedAt)));
		if (!before) error(404, 'Note not found.');
		const [after] = await tx.update(schema.pastoralNote).set({ deletedAt: new Date() }).where(eq(schema.pastoralNote.id, id)).returning();
		await audit(tx, a, { action: 'delete', entity: 'pastoral_note', entityId: id, before, after, meta: { personId: before.personId } });
		return { ok: true };
	});
}
