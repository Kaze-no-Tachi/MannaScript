/**
 * Visitor cards: a card for whoever goes on a visit, with what they need to know on the front and a
 * visit report to fill in by hand on the back. Cards leave the building with addresses on them, so
 * each print writes one audit row naming everyone printed.
 *
 * Never printed: pastoral notes, giving, or anything locked (none of it is even read here).
 * Salvation and baptism print only for someone with spiritual.view.
 * Who may print: people.view for anyone; visitation.log alone for people assigned to the printer.
 */
import { error } from '@sveltejs/kit';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import { db, schema } from '../db';
import { assigneeNames, myPersonId, myTeamIds } from './workers';
import { audit } from '../audit';
import { can, canAny, requireAny, type Actor } from '../actor';
import { config } from '../config';
import { today } from './common';
import { visitationSheet } from './visits';
import { OUTCOME_LABEL, type Outcome } from '$lib/visitation';

export const CARD_LAYOUTS = ['card', 'sheet'] as const;
export type CardLayout = (typeof CARD_LAYOUTS)[number];

/** The checkboxes on the back, matching the visit outcomes (phone calls are not visits on foot). */
export const BACK_CHECKS = ['Visited', 'Not home', OUTCOME_LABEL.left_card, OUTCOME_LABEL.gospel_presented, 'Saved', 'Assurance', OUTCOME_LABEL.invited, OUTCOME_LABEL.prayed_with, 'Asked for another visit'];

const NOTES_MAX = 260;

/** The only thing a card's QR code holds: the address of the Record a visit form for that person. */
export function visitUrl(personId: string) {
	return `${(config.baseUrl || 'http://localhost:3000').replace(/\/$/, '')}/visits/new?person=${personId}`;
}

export async function qrSvg(text: string) {
	return QRCode.toString(text, { type: 'svg', errorCorrectionLevel: 'M', margin: 0, color: { dark: '#000000', light: '#ffffff' } });
}

function age(birth: string | null, on: string) {
	if (!birth) return null;
	const [by, bm, bd] = birth.split('-').map(Number);
	const [ty, tm, td] = on.split('-').map(Number);
	return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

export const cardsQuerySchema = z.object({
	people: z.preprocess((v) => (typeof v === 'string' ? v.split(',').filter(Boolean) : v), z.array(z.string().uuid()).max(200).default([])),
	layout: z.enum(CARD_LAYOUTS).optional(),
	/** From the visitation night sheet: one card per stop, in the sheet's order, with the sheet's filters. */
	sheet: z.preprocess((v) => v === '1' || v === 'true' || v === true, z.boolean()).default(false),
	team: z.string().optional(),
	zip: z.string().optional()
});

export interface CardData {
	personId: string;
	name: string;
	household: { name: string; age: number | null }[];
	address: string[];
	phones: string[];
	firstVisit: string | null;
	invitedBy: string | null;
	reason: string;
	assignment: string | null;
	/** The last visit; its note shows in My visits only (never on paper or on a visit link). */
	lastVisit: { date: string; workers: string; outcomes: string; note: string | null } | null;
	assignedTo: string | null;
	notes: string | null;
	spiritual: string | null;
	qr: string;
}

/** Builds card contents for the people given (in that order). Checks access for every person first. */
export async function cardData(actor: Actor | null, personIds: string[]): Promise<CardData[]> {
	const a = requireAny(actor, 'people.view', 'visitation.log');
	if (!personIds.length) error(400, 'Choose at least one person.');
	const ids = [...new Set(personIds)];
	const rows = await db.select().from(schema.person).where(and(inArray(schema.person.id, ids), isNull(schema.person.deletedAt)));
	if (rows.length !== ids.length) error(404, 'Person not found.');
	if (!can(a, 'people.view')) {
		// visitation.log alone: only people assigned to the printer.
		const mine = await myPersonId(a);
		const teams = await myTeamIds(a);
		if (rows.some((p) => !((mine && p.followUpPersonId === mine) || (p.followUpTeamId && teams.includes(p.followUpTeamId))))) error(403, 'You can print cards only for people assigned to you or your team.');
	}
	const showSpiritual = can(a, 'spiritual.view');
	const on = today();
	const byId = new Map(rows.map((p) => [p.id, p]));
	const hhIds = [...new Set(rows.map((p) => p.householdId).filter((x): x is string => !!x))];
	const households = hhIds.length ? await db.select().from(schema.household).where(inArray(schema.household.id, hhIds)) : [];
	const hhById = new Map(households.map((h) => [h.id, h]));
	const residents = hhIds.length
		? await db.select().from(schema.person).where(and(inArray(schema.person.householdId, hhIds), isNull(schema.person.deletedAt), isNull(schema.person.deceasedDate)))
		: [];
	const roleOrder = (r: string | null) => (r === 'head' ? 0 : r === 'spouse' ? 1 : 2);
	const invitedField = (await db.select().from(schema.customField).where(eq(schema.customField.active, true))).find((f) => /invited\s*by/i.test(f.label));
	const userName = await assigneeNames(
		db,
		rows.map((p) => p.followUpPersonId).filter((x): x is string => Boolean(x)),
		rows.map((p) => p.followUpTeamId).filter((x): x is string => Boolean(x))
	);
	const shutInTagged = new Set(
		(await db.execute<{ person_id: string }>(sql`select pt.person_id from person_tag pt join tag t on t.id = pt.tag_id where t.name_key in ('shut-in', 'shut in', 'shutin', 'homebound') and pt.person_id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`)).rows.map((r) => r.person_id)
	);

	const out: CardData[] = [];
	for (const id of personIds) {
		const p = byId.get(id)!;
		const h = p.householdId ? hhById.get(p.householdId) : undefined;
		const src = p.address1 ? p : h;
		const cityLine = src ? [src.city, [src.state, src.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ') : '';
		const address = src ? [src.address1, src.address2, cityLine || null].filter((x): x is string => !!x) : [];
		const name = `${p.preferredName ?? p.firstName} ${p.lastName}`;
		const household = residents
			.filter((r) => r.householdId === p.householdId && p.householdId)
			.sort((x, y) => roleOrder(x.householdRole) - roleOrder(y.householdRole) || (x.birthDate ?? '').localeCompare(y.birthDate ?? ''))
			.map((r) => ({ name: `${r.preferredName ?? r.firstName} ${r.lastName}`, age: age(r.birthDate, on) }));
		const visits = await db.execute<{ visit_date: string; workers: { name?: string }[]; outcomes: string[]; assurance: boolean | null; note: string | null }>(sql`
			select visit_date, workers, outcomes, assurance, note from visit
			where deleted_at is null and (person_id = ${id} or (person_id is null and household_id = ${p.householdId}))
			order by visit_date desc, created_at desc limit 1`);
		const lv = visits.rows[0];
		const [{ n: visitCount }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from visit where deleted_at is null and (person_id = ${id} or (person_id is null and household_id = ${p.householdId}))`)).rows;
		const isVisitor = !!p.nonMemberStatus && p.nonMemberStatus !== 'member';
		const reason = shutInTagged.has(id) ? 'Shut-in' : isVisitor ? (visitCount === 0 ? 'First-time visitor' : 'Follow-up') : 'Absent member';
		let spiritual: string | null = null;
		if (showSpiritual) {
			const recs = await db.select().from(schema.spiritualRecord).where(and(eq(schema.spiritualRecord.personId, id), isNull(schema.spiritualRecord.deletedAt)));
			const saved = recs.find((r) => r.type === 'salvation');
			const baptized = recs.find((r) => r.type === 'baptism');
			const d = (x: string | null) => (x ? ' ' + new Date(x + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');
			spiritual = [saved ? `Saved${d(saved.eventDate)}` : 'No salvation recorded', baptized ? `Baptized${d(baptized.eventDate)}` : 'Not baptized'].join(' · ');
		}
		const notes = h?.notes?.trim() || null;
		out.push({
			personId: id,
			name,
			household,
			address,
			phones: [p.mobilePhone ? `Mobile ${p.mobilePhone}` : null, h?.homePhone ? `Home ${h.homePhone}` : null].filter((x): x is string => !!x),
			firstVisit: p.firstVisitDate,
			invitedBy: invitedField ? ((p.custom as Record<string, unknown> | null)?.[invitedField.key] as string | undefined) ?? null : null,
			reason,
			assignment: p.followUpStep,
			lastVisit: lv
				? {
						date: lv.visit_date,
						workers: (lv.workers ?? []).map((w) => w.name).filter(Boolean).join(', '),
						outcomes: [...(lv.outcomes ?? []).map((o) => OUTCOME_LABEL[o as Outcome] ?? o), ...(lv.assurance ? ['Assurance'] : [])].join(', '),
						note: lv.note
					}
				: null,
			assignedTo: userName.get(p.followUpPersonId ?? p.followUpTeamId ?? '') ?? null,
			notes: notes && notes.length > NOTES_MAX ? notes.slice(0, NOTES_MAX).replace(/\s+\S*$/, '') + '… more in MannaScript' : notes,
			spiritual,
			qr: visitUrl(id)
		});
	}
	return out;
}

/** People for the cards: the ids given, or the visitation night sheet's stops in its order. */
export async function cardPeople(actor: Actor | null, q: z.infer<typeof cardsQuerySchema>) {
	if (!q.sheet) return q.people;
	const sheet = await visitationSheet(actor, { team: q.team ?? '', zip: q.zip ?? '' });
	return sheet.groups.flatMap((g) => g.entries.map((e) => e.personIds[0].id));
}

export async function cardLayoutFor(actor: Actor, wanted?: CardLayout): Promise<CardLayout> {
	if (wanted) {
		await db.update(schema.user).set({ cardLayout: wanted }).where(eq(schema.user.id, actor.userId));
		return wanted;
	}
	const [u] = await db.select({ l: schema.user.cardLayout }).from(schema.user).where(eq(schema.user.id, actor.userId));
	return (u?.l as CardLayout | undefined) ?? 'card';
}

export async function auditCardPrint(actor: Actor, cards: CardData[], layout: CardLayout) {
	await audit(db, actor, { action: 'pdf', entity: 'pdf', entityId: 'visitor_cards', meta: { layout, people: cards.map((c) => ({ id: c.personId, name: c.name })) } });
}

export const canPrintCards = (a: Actor | null) => canAny(a, 'people.view', 'visitation.log');
