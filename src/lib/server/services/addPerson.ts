/**
 * "Add a person" in one step: the person, their household (new or existing), how they are joining
 * (visitor, attender, prospect, or received into membership), the baptism when received by experience
 * and baptism, and an optional photo. One transaction; each record gets its own audit row. If anything
 * fails, nothing is saved and an uploaded photo is removed again.
 */
import { error } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Q, type Tx } from '../db';
import { audit } from '../audit';
import { can, requireAny, type Actor } from '../actor';
import { emptyToNull, isoDate, optDate, optText, reqText, today } from './common';
import { removeFiles, store } from './photos';
import { validateTimeline } from './churchbook';

export const JOINING = ['visitor', 'attender', 'prospect', 'received_experience_baptism', 'received_letter', 'received_statement'] as const;
export type Joining = (typeof JOINING)[number];

const email = z.preprocess(emptyToNull, z.string().trim().email('Not an email address').max(200).nullable().optional());

export const addPersonSchema = z
	.object({
		firstName: reqText(80),
		lastName: reqText(80),
		preferredName: optText(80),
		mobilePhone: optText(40),
		email,
		birthDate: optDate,
		/** Only when the person lives somewhere other than the household. */
		address1: optText(200),
		address2: optText(200),
		city: optText(100),
		state: optText(40),
		postalCode: optText(20),
		household: z.discriminatedUnion('mode', [
			z.object({ mode: z.literal('none') }),
			z.object({ mode: z.literal('existing'), id: z.string().uuid(), role: z.enum(['head', 'spouse', 'child', 'other']) }),
			z.object({
				mode: z.literal('new'),
				role: z.enum(['head', 'spouse', 'child', 'other']),
				name: optText(120),
				address1: optText(200),
				address2: optText(200),
				city: optText(100),
				state: optText(40),
				postalCode: optText(20),
				homePhone: optText(40)
			})
		]),
		joining: z.enum(JOINING, { message: 'Choose how they are joining.' }),
		firstVisitDate: optDate,
		receivedDate: optDate,
		businessMeetingDate: optDate,
		church: optText(200),
		baptismDate: optDate,
		baptizedBy: optText(200)
	})
	.refine((d) => !d.joining.startsWith('received_') || Boolean(d.receivedDate), { message: 'Enter the date they were received.', path: ['receivedDate'] });

export type AddPersonInput = z.infer<typeof addPersonSchema>;

export async function addPerson(actor: Actor | null, input: unknown, photo: File | null = null) {
	const a = requireAny(actor, 'people.edit');
	const d = addPersonSchema.parse(input);
	if (d.joining === 'received_experience_baptism' && !can(a, 'spiritual.edit')) {
		error(403, 'Your role cannot record a baptism. Choose another way of joining, or ask the clerk.');
	}
	const photoKey = photo ? await store(photo) : null;
	try {
		return await db.transaction((tx) => save(tx, a, d, photoKey));
	} catch (e) {
		await removeFiles(photoKey);
		throw e;
	}
}

async function save(tx: Tx, a: Actor, d: AddPersonInput, photoKey: string | null) {
	let householdId: string | null = null;
	let role = 'other';
	if (d.household.mode === 'existing') {
		const [h] = await tx.select({ id: schema.household.id }).from(schema.household).where(and(eq(schema.household.id, d.household.id), isNull(schema.household.deletedAt)));
		if (!h) error(400, 'That household does not exist.');
		householdId = h.id;
		role = d.household.role;
	} else if (d.household.mode === 'new') {
		const { mode: _m, role: r, name, ...address } = d.household;
		void _m;
		const [h] = await tx.insert(schema.household).values({ ...address, name: name || `${d.lastName} household` }).returning();
		await audit(tx, a, { action: 'create', entity: 'household', entityId: h.id, after: h });
		householdId = h.id;
		role = r;
	}

	const received = d.joining.startsWith('received_');
	const nonMember = (received ? 'attender' : d.joining) as 'attender' | 'visitor' | 'prospect';
	const [p] = await tx
		.insert(schema.person)
		.values({
			firstName: d.firstName,
			lastName: d.lastName,
			preferredName: d.preferredName,
			mobilePhone: d.mobilePhone,
			email: d.email,
			birthDate: d.birthDate,
			address1: d.address1,
			address2: d.address2,
			city: d.city,
			state: d.state,
			postalCode: d.postalCode,
			householdId,
			householdRole: role,
			nonMemberStatus: nonMember,
			firstVisitDate: d.joining === 'visitor' ? (d.firstVisitDate ?? today()) : null,
			photoKey
		})
		.returning();
	if (householdId) await tx.insert(schema.householdHistory).values({ personId: p.id, householdId, role, startDate: d.receivedDate ?? today() });
	await audit(tx, a, { action: 'create', entity: 'person', entityId: p.id, after: p });

	let event = null;
	let baptism = null;
	if (received) {
		[event] = await tx
			.insert(schema.membershipEvent)
			.values({
				personId: p.id,
				type: d.joining,
				eventDate: isoDate.parse(d.receivedDate),
				businessMeetingDate: d.businessMeetingDate,
				church: d.joining === 'received_letter' ? d.church : null
			})
			.returning();
		await audit(tx, a, { action: 'create', entity: 'membership_event', entityId: event.id, after: event, meta: { personId: p.id } });
		if (d.joining === 'received_experience_baptism') {
			const [church] = await tx.select().from(schema.setting).where(eq(schema.setting.key, 'church'));
			[baptism] = await tx
				.insert(schema.spiritualRecord)
				.values({
					personId: p.id,
					type: 'baptism',
					eventDate: d.baptismDate ?? d.receivedDate,
					place: (church?.value as { name?: string } | undefined)?.name ?? null,
					byWhom: d.baptizedBy,
					elsewhere: false
				})
				.returning();
			await audit(tx, a, { action: 'create', entity: 'spiritual_record', entityId: baptism.id, after: baptism, meta: { personId: p.id } });
		}
	}
	return { person: p, householdId, event, baptism };
}

// ---------------------------------------------------------------------------
// Joining an existing person (a visitor or attender becomes a member)
// ---------------------------------------------------------------------------

export const joinSchema = z
	.object({
		joining: z.enum(['received_experience_baptism', 'received_letter', 'received_statement'], { message: 'Choose how they are being received.' }),
		receivedDate: isoDate,
		businessMeetingDate: optDate,
		church: optText(200),
		baptismDate: optDate,
		baptizedBy: optText(200)
	});

/**
 * Receives an existing person into membership: the membership event, and the baptism when received by
 * experience and baptism, in one transaction with an audit row each. Nothing about the person is re-entered.
 */
/** A baptism at this church (not one elsewhere), if one is recorded. */
export async function baptismHere(q: Q, personId: string) {
	const [b] = await q
		.select()
		.from(schema.spiritualRecord)
		.where(and(eq(schema.spiritualRecord.personId, personId), eq(schema.spiritualRecord.type, 'baptism'), eq(schema.spiritualRecord.elsewhere, false), isNull(schema.spiritualRecord.deletedAt)));
	return b ?? null;
}

export async function joinPerson(actor: Actor | null, personId: string, input: unknown) {
	const a = requireAny(actor, 'people.edit');
	const d = joinSchema.parse(input);
	if (d.joining === 'received_experience_baptism' && !can(a, 'spiritual.edit')) error(403, 'Your role cannot record a baptism. Choose another way of joining, or ask the clerk.');
	return db.transaction(async (tx) => {
		const [p] = await tx.select().from(schema.person).where(and(eq(schema.person.id, personId), isNull(schema.person.deletedAt)));
		if (!p) error(404, 'Person not found.');
		const [event] = await tx
			.insert(schema.membershipEvent)
			.values({ personId, type: d.joining, eventDate: d.receivedDate, businessMeetingDate: d.businessMeetingDate, church: d.joining === 'received_letter' ? d.church : null })
			.returning();
		await validateTimeline(tx, personId);
		await audit(tx, a, { action: 'create', entity: 'membership_event', entityId: event.id, after: event, meta: { personId } });
		let baptism = null;
		const existing = d.joining === 'received_experience_baptism' ? await baptismHere(tx, personId) : null;
		if (d.joining === 'received_experience_baptism' && existing) {
			// Already baptized here (recorded before joining): use that record; never a second baptism.
			baptism = existing;
		} else if (d.joining === 'received_experience_baptism') {
			const [church] = await tx.select().from(schema.setting).where(eq(schema.setting.key, 'church'));
			[baptism] = await tx
				.insert(schema.spiritualRecord)
				.values({ personId, type: 'baptism', eventDate: d.baptismDate ?? d.receivedDate, place: (church?.value as { name?: string } | undefined)?.name ?? null, byWhom: d.baptizedBy, elsewhere: false })
				.returning();
			await audit(tx, a, { action: 'create', entity: 'spiritual_record', entityId: baptism.id, after: baptism, meta: { personId } });
		}
		return { event, baptism };
	});
}
