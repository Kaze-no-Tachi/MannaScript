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
import { can, requireAny, requirePersonVisible, type Actor } from '../actor';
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

/**
 * What else points at a spiritual record: visits marked Saved that created it, and (for a baptism here)
 * a "received by experience and baptism" entry in the church book. Deleting the record leaves those in
 * place; the visits lose their link.
 */
async function spiritualLinks(q: Q, rec: typeof schema.spiritualRecord.$inferSelect) {
	const visits = await q
		.select({ id: schema.visit.id, visitDate: schema.visit.visitDate })
		.from(schema.visit)
		.where(and(eq(schema.visit.salvationRecordId, rec.id), isNull(schema.visit.deletedAt)));
	const received =
		rec.type === 'baptism' && !rec.elsewhere
			? await q
					.select({ id: schema.membershipEvent.id, eventDate: schema.membershipEvent.eventDate })
					.from(schema.membershipEvent)
					.where(and(eq(schema.membershipEvent.personId, rec.personId), eq(schema.membershipEvent.type, 'received_experience_baptism'), isNull(schema.membershipEvent.deletedAt)))
			: [];
	return { visits, receivedEntries: received };
}

/** One spiritual record with the person's name and what links to it (for the edit and delete dialogs). */
export async function getSpiritual(actor: Actor | null, id: string) {
	requireAny(actor, 'spiritual.view');
	const [rec] = await db.select().from(schema.spiritualRecord).where(and(eq(schema.spiritualRecord.id, id), isNull(schema.spiritualRecord.deletedAt)));
	if (!rec) error(404, 'Record not found.');
	const [p] = await db.select({ firstName: schema.person.firstName, lastName: schema.person.lastName, preferredName: schema.person.preferredName }).from(schema.person).where(eq(schema.person.id, rec.personId));
	return { record: rec, personName: p ? `${p.preferredName ?? p.firstName} ${p.lastName}` : '', links: await spiritualLinks(db, rec) };
}

/**
 * Deletes only the spiritual record. A visit marked Saved that created it keeps its outcome but loses the
 * link (one audit row per visit); a church book entry stays as it is. The audit row keeps the whole record.
 */
export async function deleteSpiritual(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'spiritual.edit');
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.spiritualRecord).where(and(eq(schema.spiritualRecord.id, id), isNull(schema.spiritualRecord.deletedAt)));
		if (!before) error(404, 'Record not found.');
		const links = await spiritualLinks(tx, before);
		for (const v of links.visits) {
			const [vb] = await tx.select().from(schema.visit).where(eq(schema.visit.id, v.id));
			const [va] = await tx.update(schema.visit).set({ salvationRecordId: null, updatedAt: new Date() }).where(eq(schema.visit.id, v.id)).returning();
			await audit(tx, a, { action: 'update', entity: 'visit', entityId: v.id, before: vb, after: va, meta: { personId: before.personId, reason: 'salvation record deleted', spiritualRecordId: id } });
		}
		const [after] = await tx.update(schema.spiritualRecord).set({ deletedAt: new Date() }).where(eq(schema.spiritualRecord.id, id)).returning();
		await audit(tx, a, { action: 'delete', entity: 'spiritual_record', entityId: id, before, after, meta: { personId: before.personId, links } });
		return { ok: true, visitsUnlinked: links.visits.length };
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

// ---------------------------------------------------------------------------
// Record an event: one entry point for salvation, baptism and the church book
// ---------------------------------------------------------------------------

export const SPIRITUAL_KINDS = ['saved', 'baptized'] as const;

const stepSchema = z.object({ eventDate: optDate, byWhom: optText(200) });
export const recordEventSchema = z.object({
	kind: z.enum([...SPIRITUAL_KINDS, ...MEMBERSHIP_EVENT_TYPES]),
	eventDate: isoDate,
	notes: optText(2000),
	/** Saved: the place (service, visitation, home). Baptized elsewhere: the church. */
	place: optText(200),
	byWhom: optText(200),
	/** Baptized: at another church, and whether that baptism is accepted. */
	elsewhere: z.boolean().optional(),
	accepted: z.boolean().nullable().optional(),
	/** Church book entries. */
	church: optText(200),
	businessMeetingDate: optDate,
	/** Received by experience and baptism: the baptism (date defaults to the received date) and, optionally, salvation. */
	baptism: stepSchema.nullable().optional(),
	salvation: stepSchema.nullable().optional(),
	/** Received by letter or statement: an optional baptism at another church. */
	baptismElsewhere: z.object({ church: optText(200), accepted: z.boolean() }).nullable().optional()
});

/** What the dialog needs to know about the person before it opens. */
export async function eventContext(actor: Actor | null, personId: string) {
	const a = await requirePersonVisible(actor, personId);
	const canSpiritual = can(a, 'spiritual.view');
	const rows = canSpiritual
		? await db.select().from(schema.spiritualRecord).where(and(eq(schema.spiritualRecord.personId, personId), isNull(schema.spiritualRecord.deletedAt)))
		: [];
	const salvation = rows.find((r) => r.type === 'salvation') ?? null;
	const here = rows.find((r) => r.type === 'baptism' && !r.elsewhere) ?? null;
	return {
		can: { people: can(a, 'people.edit'), spiritual: can(a, 'spiritual.edit') },
		salvation: salvation ? { id: salvation.id, date: salvation.eventDate } : null,
		baptismHere: here ? { id: here.id, date: here.eventDate } : null,
		anyBaptism: rows.some((r) => r.type === 'baptism')
	};
}

/**
 * Records what happened to a person: Saved, Baptized, or a church book entry. Received by experience and
 * baptism also writes the baptism (and, if given, the salvation) in the same transaction, one audit row
 * each. Every record checks its own permission: spiritual records need spiritual.edit, church book
 * entries need people.edit. Without spiritual.edit the church book entry still saves and the baptism is
 * left for the clerk; the person then shows on the needs-baptism list.
 */
export async function recordEvent(actor: Actor | null, personId: string, input: unknown) {
	const a = requireAny(actor, 'people.edit', 'spiritual.edit');
	const d = recordEventSchema.parse(input);
	const spiritualOk = can(a, 'spiritual.edit');
	const isSpiritual = (SPIRITUAL_KINDS as readonly string[]).includes(d.kind);
	if (isSpiritual && !spiritualOk) error(403, 'Your role cannot record salvation or baptism.');
	if (!isSpiritual && !can(a, 'people.edit')) error(403, 'Your role cannot record church book entries.');
	return db.transaction(async (tx) => {
		await requireLivePerson(tx, personId);
		const existing = await tx.select().from(schema.spiritualRecord).where(and(eq(schema.spiritualRecord.personId, personId), isNull(schema.spiritualRecord.deletedAt)));
		const salvationOnFile = existing.find((r) => r.type === 'salvation');
		const baptismHereOnFile = existing.find((r) => r.type === 'baptism' && !r.elsewhere);
		const out: { event: typeof schema.membershipEvent.$inferSelect | null; salvation: typeof schema.spiritualRecord.$inferSelect | null; baptism: typeof schema.spiritualRecord.$inferSelect | null; existingBaptism: { id: string; date: string | null } | null; baptismPending: boolean } = { event: null, salvation: null, baptism: null, existingBaptism: null, baptismPending: false };
		const writeSpiritual = async (v: typeof schema.spiritualRecord.$inferInsert) => {
			const [row] = await tx.insert(schema.spiritualRecord).values(v).returning();
			await audit(tx, a, { action: 'create', entity: 'spiritual_record', entityId: row.id, after: row, meta: { personId } });
			return row;
		};
		const churchName = async () => {
			const [c] = await tx.select().from(schema.setting).where(eq(schema.setting.key, 'church'));
			return (c?.value as { name?: string } | undefined)?.name ?? null;
		};

		if (d.kind === 'saved') {
			// One salvation per person: a second profession is a profession of assurance (recorded through a visit).
			if (salvationOnFile) error(409, `Already saved${salvationOnFile.eventDate ? ` on ${fmt(salvationOnFile.eventDate)}` : ''}. A second profession is a profession of assurance; record it with a visit.`);
			out.salvation = await writeSpiritual({ personId, type: 'salvation', eventDate: d.eventDate, place: d.place, byWhom: d.byWhom, notes: d.notes, elsewhere: false });
			return out;
		}
		if (d.kind === 'baptized') {
			const elsewhere = Boolean(d.elsewhere);
			if (!elsewhere && baptismHereOnFile) error(409, `Already baptized here${baptismHereOnFile.eventDate ? ` on ${fmt(baptismHereOnFile.eventDate)}` : ''}.`);
			const accepted = elsewhere ? (d.accepted ?? (await defaultAccepted(tx, personId))) : null;
			out.baptism = await writeSpiritual({ personId, type: 'baptism', eventDate: d.eventDate, place: elsewhere ? d.place : (d.place ?? (await churchName())), byWhom: d.byWhom, notes: d.notes, elsewhere, accepted });
			return out;
		}

		// A church book entry.
		const [event] = await tx
			.insert(schema.membershipEvent)
			.values({ personId, type: d.kind, eventDate: d.eventDate, church: ['received_letter', 'dismissed_letter', 'letter_requested'].includes(d.kind) ? d.church : null, businessMeetingDate: d.businessMeetingDate, notes: d.notes })
			.returning();
		await validateTimeline(tx, personId);
		await audit(tx, a, { action: 'create', entity: 'membership_event', entityId: event.id, after: event, meta: { personId, label: EVENT_LABEL[event.type] } });
		out.event = event;

		if (d.kind === 'received_experience_baptism') {
			if (!spiritualOk) {
				out.baptismPending = !baptismHereOnFile;
			} else {
				if (baptismHereOnFile) out.existingBaptism = { id: baptismHereOnFile.id, date: baptismHereOnFile.eventDate };
				else out.baptism = await writeSpiritual({ personId, type: 'baptism', eventDate: d.baptism?.eventDate ?? d.eventDate, place: await churchName(), byWhom: d.baptism?.byWhom ?? null, elsewhere: false });
				const s = d.salvation;
				if (!salvationOnFile && s && (s.eventDate || s.byWhom)) out.salvation = await writeSpiritual({ personId, type: 'salvation', eventDate: s.eventDate ?? null, byWhom: s.byWhom ?? null, elsewhere: false });
			}
		}
		if ((d.kind === 'received_letter' || d.kind === 'received_statement') && d.baptismElsewhere && spiritualOk && !existing.some((r) => r.type === 'baptism')) {
			out.baptism = await writeSpiritual({ personId, type: 'baptism', place: d.baptismElsewhere.church, elsewhere: true, accepted: d.baptismElsewhere.accepted });
		}
		return out;
	});
}
