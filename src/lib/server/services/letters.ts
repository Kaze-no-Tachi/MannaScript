/**
 * Letters (letters.md): templates with fixed merge fields, letters to one person or household or to a
 * whole list, printed for a #10 window envelope, and the log.
 *
 * - Templates live in Settings, Letters (letters.manage or admin.settings). Every change is a new
 *   version, kept, so a letter in the log knows which wording was sent.
 * - Making letters needs letters.send and people.view. Fields from an area the sender can't see (the
 *   Sunday school class and the class roll) print blank for them, and the preview says so.
 * - A batch is created first (who, which template version, the note); its PDF is made from it. The
 *   first time the PDF is made the letters are logged and each counts as a contact for follow-up (a
 *   visit row with source letter). An emailed letter is logged when it is sent.
 * - Each letter's own PDF is kept as a document on the person, or on the household for a household
 *   letter (documents.md), and printing it again opens that file. The log also keeps the values the
 *   letter was made with (letter_log.merged), so a letter from before PDFs were kept is rebuilt exactly.
 */
import { error } from '@sveltejs/kit';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { can, canAny, requireAny, type Actor } from '../actor';
import { config } from '../config';
import { getChurch } from './settings';
import { statusSql, today } from './common';
import { renderTypst, renderTypstPages } from './pdf';
import { discardMade, letterDocument, openLetterDocument, recordMade, saveMade, storeMade } from './documents';
import { fmtDate } from '#lib/format';
import { familyName, labelSheets, AVERY_5160, type MailingLabel } from '#lib/labels';
import {
	ADDRESS_BOX,
	MERGE_FIELDS,
	LATE_KEYS,
	addressee,
	andList,
	fieldError,
	fieldsIn,
	greeted,
	householdGreeting,
	merge,
	paragraphs,
	usesEvent,
	type GreetPerson
} from '#lib/letters';

const SEND = 'letters.send' as const;
const MANAGE = ['letters.manage', 'admin.settings'] as const;
const KIND_ORDER: Record<string, number> = { first_visit: 0, missed_you: 1, invited: 2 };

export function longDate(d: string) {
	return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/** Sending letters: letters.send, and seeing people (every letter is to someone on the people list). */
function requireSend(actor: Actor | null | undefined) {
	const a = requireAny(actor, SEND);
	if (!can(a, 'people.view')) error(403, 'Letters go to people, and your role can’t see the people list.');
	return a;
}

/** Fields from areas this actor can't see: printed blank for them. */
export function hiddenFields(a: Actor): string[] {
	const seesClasses = canAny(a, 'ss.view', 'groups.view');
	return MERGE_FIELDS.filter((f) => f.area === 'sundaySchool' && !seesClasses).map((f) => f.key);
}

// ---------------------------------------------------------------------------
// Settings: the window envelope
// ---------------------------------------------------------------------------

export const letterSettingsSchema = z.object({
	/** Place the name and address for a #10 window envelope. Off prints it as an ordinary letter. */
	windowEnvelope: z.boolean().default(true)
});
export type LetterSettings = z.infer<typeof letterSettingsSchema>;

export async function letterSettings(): Promise<LetterSettings> {
	const [row] = await db.select().from(schema.setting).where(eq(schema.setting.key, 'letters'));
	return letterSettingsSchema.parse(row?.value ?? {});
}

export async function updateLetterSettings(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, ...MANAGE);
	const after = letterSettingsSchema.parse(input);
	const before = await letterSettings();
	await db.transaction(async (tx) => {
		await tx.insert(schema.setting).values({ key: 'letters', value: after }).onConflictDoUpdate({ target: schema.setting.key, set: { value: after, updatedAt: sql`now()` } });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'letters', before, after });
	});
	return after;
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

type TemplateRow = typeof schema.letterTemplate.$inferSelect;

const bodyText = z
	.string()
	.max(20000, 'Keep the letter under 20,000 characters.')
	.superRefine((v, ctx) => {
		const msg = fieldError(v);
		if (msg) ctx.addIssue({ code: 'custom', message: msg });
	});

export const templateSchema = z.object({
	name: z.string().trim().min(1, 'Give the template a name.').max(80),
	body: bodyText.default(''),
	closing: z.string().trim().max(80).default('In Christ,'),
	signatureName: z.string().trim().max(120).default(''),
	signatureTitle: z.string().trim().max(120).default(''),
	allowEmail: z.boolean().default(false)
});

function shape(t: TemplateRow) {
	return {
		id: t.id,
		kind: t.kind,
		name: t.name,
		body: t.body,
		closing: t.closing,
		signatureName: t.signatureName,
		signatureTitle: t.signatureTitle,
		hasSignature: Boolean(t.signatureKey),
		allowEmail: t.allowEmail,
		version: t.version,
		updatedAt: t.updatedAt,
		deletable: t.kind !== 'plain',
		usesEvent: usesEvent(t.body)
	};
}
export type LetterTemplate = ReturnType<typeof shape>;

/** Templates in tile order: the starting three, the church's own by name, and Plain letter last. */
export async function listTemplates(actor: Actor | null) {
	requireAny(actor, SEND, ...MANAGE);
	const rows = await db.select().from(schema.letterTemplate).where(isNull(schema.letterTemplate.deletedAt));
	const rank = (t: TemplateRow) => (t.kind === 'plain' ? 99 : (KIND_ORDER[t.kind ?? ''] ?? 10));
	return rows.sort((x, y) => rank(x) - rank(y) || x.name.localeCompare(y.name)).map(shape);
}

async function loadTemplate(q: Q, id: string) {
	if (!z.string().uuid().safeParse(id).success) error(404, 'Template not found.');
	const [t] = await q.select().from(schema.letterTemplate).where(and(eq(schema.letterTemplate.id, id), isNull(schema.letterTemplate.deletedAt)));
	if (!t) error(404, 'Template not found.');
	return t;
}

export async function getTemplate(actor: Actor | null, id: string) {
	requireAny(actor, SEND, ...MANAGE);
	return shape(await loadTemplate(db, id));
}

async function addVersion(tx: Q, a: Actor, t: TemplateRow) {
	await tx.insert(schema.letterTemplateVersion).values({
		templateId: t.id,
		version: t.version,
		name: t.name,
		body: t.body,
		closing: t.closing,
		signatureName: t.signatureName,
		signatureTitle: t.signatureTitle,
		signatureKey: t.signatureKey,
		allowEmail: t.allowEmail,
		createdBy: a.userId,
		createdByName: a.name
	});
}

/** A new template ("Save as a new template" from a letter, or Add a template in Settings). */
export async function createTemplate(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, ...MANAGE);
	const d = templateSchema.parse(input);
	return db.transaction(async (tx) => {
		const [t] = await tx.insert(schema.letterTemplate).values({ ...d, kind: null, version: 1 }).returning();
		await addVersion(tx, a, t);
		await audit(tx, a, { action: 'create', entity: 'letter_template', entityId: t.id, after: t });
		return shape(t);
	});
}

export async function updateTemplate(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, ...MANAGE);
	const d = templateSchema.parse(input);
	return db.transaction(async (tx) => {
		const before = await loadTemplate(tx, id);
		const same = (Object.keys(d) as (keyof typeof d)[]).every((k) => before[k] === d[k]);
		if (same) return shape(before);
		const [after] = await tx
			.update(schema.letterTemplate)
			.set({ ...d, version: before.version + 1, updatedAt: new Date() })
			.where(eq(schema.letterTemplate.id, id))
			.returning();
		await addVersion(tx, a, after);
		await audit(tx, a, { action: 'update', entity: 'letter_template', entityId: id, before, after });
		return shape(after);
	});
}

export async function deleteTemplate(actor: Actor | null, id: string) {
	const a = requireAny(actor, ...MANAGE);
	return db.transaction(async (tx) => {
		const before = await loadTemplate(tx, id);
		if (before.kind === 'plain') error(409, 'Plain letter is always there, for a one-off letter of any kind. It can be changed but not deleted.');
		await tx.update(schema.letterTemplate).set({ deletedAt: new Date() }).where(eq(schema.letterTemplate.id, id));
		await audit(tx, a, { action: 'delete', entity: 'letter_template', entityId: id, before });
		return { ok: true };
	});
}

/** A template's versions, newest first. */
export async function templateVersions(actor: Actor | null, id: string) {
	requireAny(actor, ...MANAGE);
	await loadTemplate(db, id);
	return db
		.select({ version: schema.letterTemplateVersion.version, name: schema.letterTemplateVersion.name, body: schema.letterTemplateVersion.body, createdAt: schema.letterTemplateVersion.createdAt, createdByName: schema.letterTemplateVersion.createdByName })
		.from(schema.letterTemplateVersion)
		.where(eq(schema.letterTemplateVersion.templateId, id))
		.orderBy(desc(schema.letterTemplateVersion.version));
}

async function templateVersion(templateId: string, version: number) {
	const [v] = await db
		.select()
		.from(schema.letterTemplateVersion)
		.where(and(eq(schema.letterTemplateVersion.templateId, templateId), eq(schema.letterTemplateVersion.version, version)));
	if (!v) error(404, 'That version of the template is missing.');
	return v;
}

// Signature pictures --------------------------------------------------------

const SIG_KEY = /^[0-9a-f-]{36}$/;
const sigDir = () => path.join(config.photosDir, 'letters');
export const signaturePath = (key: string) => path.join(sigDir(), `${key}.png`);
const exists = (p: string) => access(p).then(() => true, () => false);

/** A PNG of a signature, trimmed and kept small. A new picture is a new version of the template. */
export async function uploadSignature(actor: Actor | null, id: string, file: File | null) {
	const a = requireAny(actor, ...MANAGE);
	await loadTemplate(db, id);
	if (!file || typeof file.arrayBuffer !== 'function' || !file.size) error(400, 'Choose a PNG of the signature.');
	if (file.size > 1024 * 1024) error(413, 'That picture is too large (1 MB limit).');
	const buf = Buffer.from(await file.arrayBuffer());
	if (buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') error(400, 'Upload the signature as a PNG.');
	let png: Buffer;
	try {
		png = await sharp(buf, { failOn: 'error', limitInputPixels: 40_000_000 }).trim().resize(900, 300, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
	} catch {
		error(400, 'That file could not be read as a picture.');
	}
	const key = randomUUID();
	await mkdir(sigDir(), { recursive: true });
	await writeFile(signaturePath(key), png);
	return setSignature(a, id, key);
}

export async function removeSignature(actor: Actor | null, id: string) {
	const a = requireAny(actor, ...MANAGE);
	return setSignature(a, id, null);
}

async function setSignature(a: Actor, id: string, key: string | null) {
	return db.transaction(async (tx) => {
		const before = await loadTemplate(tx, id);
		const [after] = await tx.update(schema.letterTemplate).set({ signatureKey: key, version: before.version + 1, updatedAt: new Date() }).where(eq(schema.letterTemplate.id, id)).returning();
		await addVersion(tx, a, after);
		await audit(tx, a, { action: 'update', entity: 'letter_template', entityId: id, before, after, meta: { signature: key ? 'uploaded' : 'removed' } });
		return shape(after);
	});
}

// ---------------------------------------------------------------------------
// Who the letters go to
// ---------------------------------------------------------------------------

type PersonRow = {
	id: string;
	first_name: string;
	preferred_name: string | null;
	last_name: string;
	household_id: string | null;
	household_role: string;
	birth_date: string | null;
	first_visit_date: string | null;
	email: string | null;
	deceased_date: string | null;
	household_name: string | null;
	head_last: string | null;
	a1: string | null;
	a2: string | null;
	city: string | null;
	state: string | null;
	zip: string | null;
};

function ageOn(birth: string | null, on: string) {
	if (!birth) return null;
	const [by, bm, bd] = birth.split('-').map(Number);
	const [y, m, d] = on.split('-').map(Number);
	return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

const greetOf = (r: PersonRow, on: string): GreetPerson & { id: string } => ({ id: r.id, firstName: r.first_name, preferredName: r.preferred_name, lastName: r.last_name, role: r.household_role, age: ageOn(r.birth_date, on) });
const fullName = (r: PersonRow) => `${r.preferred_name ?? r.first_name} ${r.last_name}`;

async function loadPeople(ids: string[], where = sql`p.id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`): Promise<PersonRow[]> {
	if (!ids.length) return [];
	const rows = await db.execute<PersonRow>(sql`
		select p.id, p.first_name, p.preferred_name, p.last_name, p.household_id, p.household_role, p.birth_date, p.first_visit_date, p.email, p.deceased_date,
			h.name as household_name,
			(select hp.last_name from person hp where hp.household_id = h.id and hp.deleted_at is null and hp.household_role = 'head' order by hp.created_at limit 1) as head_last,
			case when p.address1 is not null then p.address1 else h.address1 end as a1,
			case when p.address1 is not null then p.address2 else h.address2 end as a2,
			case when p.address1 is not null then p.city else h.city end as city,
			case when p.address1 is not null then p.state else h.state end as state,
			case when p.address1 is not null then p.postal_code else h.postal_code end as zip
		from person p left join household h on h.id = p.household_id and h.deleted_at is null
		where ${where} and p.deleted_at is null and not p.account_placeholder`);
	return rows.rows;
}

export interface Recipient {
	/** One letter: to a household (householdId) or to one person (personId). */
	householdId: string | null;
	personId: string | null;
	/** The people on the list this letter is for (logged on each one's page). */
	personIds: string[];
	addressee: string;
	/** Address lines without the name, or null when there is none on file. */
	address: string[] | null;
	zip: string;
	sortName: string;
	greeting: string;
	email: string | null;
	values: Record<string, string>;
	/** The letter's date as printed ("December 21, 2026"); today when not set. */
	date?: string;
}

/** What letter_log.merged keeps: everything about the recipient that the printed letter used. */
const mergedOf = (l: Recipient) => ({ addressee: l.addressee, address: l.address, zip: l.zip, greeting: l.greeting, email: l.email, values: l.values, date: l.date ?? longDate(today()) });

const mergedSchema = z.object({
	addressee: z.string(),
	address: z.array(z.string()).nullable(),
	zip: z.string().default(''),
	greeting: z.string(),
	email: z.string().nullable().default(null),
	values: z.record(z.string(), z.string()),
	date: z.string()
});

export interface Skipped {
	id: string;
	name: string;
	reason: string;
}

/**
 * The letters for these people: one per household (the people of the list who live there, greeting
 * its adults) or one per person. People with no address are left out and listed; so are the deceased.
 * In address order: ZIP code, then name.
 */
export async function recipients(a: Actor, personIds: string[], per: 'household' | 'person', opts: { requireAddress?: boolean } = {}): Promise<{ letters: Recipient[]; skipped: Skipped[] }> {
	const requireAddress = opts.requireAddress ?? true;
	const on = today();
	const people = await loadPeople([...new Set(personIds)]);
	const skipped: Skipped[] = [];
	const living = people.filter((p) => {
		if (p.deceased_date) skipped.push({ id: p.id, name: fullName(p), reason: 'Deceased' });
		return !p.deceased_date;
	});
	// Groups: a household, or one person.
	const groups = new Map<string, PersonRow[]>();
	for (const p of living) {
		const key = per === 'household' && p.household_id ? `h:${p.household_id}` : `p:${p.id}`;
		(groups.get(key) ?? groups.set(key, []).get(key)!).push(p);
	}
	// A household letter about children only (Missing lately) greets the parents.
	const childOnly = [...groups.entries()].filter(([k, g]) => k.startsWith('h:') && greeted(g.map((p) => greetOf(p, on))).every((x) => x.role === 'child' || (x.age !== null && x.age < 18)));
	const parents = new Map<string, PersonRow[]>();
	if (childOnly.length) {
		const hs = childOnly.map(([k]) => k.slice(2));
		const rows = await loadPeople(hs, sql`p.household_id in (${sql.join(hs.map((h) => sql`${h}::uuid`), sql`, `)}) and p.household_role in ('head', 'spouse') and p.deceased_date is null`);
		for (const r of rows) (parents.get(r.household_id!) ?? parents.set(r.household_id!, []).get(r.household_id!)!).push(r);
	}

	const ids = living.map((p) => p.id);
	const facts = await personFacts(a, ids);
	const church = await getChurch();
	const letters: Recipient[] = [];
	for (const [key, g] of groups) {
		const household = key.startsWith('h:');
		const greetRows = household && parents.get(g[0].household_id!)?.length ? parents.get(g[0].household_id!)! : g;
		const greetPeople = greetRows.map((p) => greetOf(p, on));
		const g1 = greeted(greetPeople)[0];
		const firstRow = greetRows.find((r) => r.id === g1?.id) ?? g[0];
		const fam = familyName(firstRow.household_name, firstRow.head_last ?? firstRow.last_name);
		const name = household ? addressee(greetPeople, fam) : fullName(g[0]);
		const withAddress = [firstRow, ...g].find((r) => r.a1);
		const address = withAddress ? [withAddress.a1!, ...(withAddress.a2 ? [withAddress.a2] : []), [withAddress.city, [withAddress.state, withAddress.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')] : null;
		if (!address && requireAddress) {
			for (const p of g) skipped.push({ id: p.id, name: fullName(p), reason: 'No address on file' });
			continue;
		}
		const visits = g.map((p) => p.first_visit_date).filter((x): x is string => !!x).sort();
		const attended = g.map((p) => facts.lastAttended.get(p.id)).filter((x): x is string => !!x).sort();
		const classes = [...new Set(g.flatMap((p) => facts.classes.get(p.id) ?? []))];
		const greeting = household ? householdGreeting(greetPeople) : `Dear ${g[0].preferred_name ?? g[0].first_name}`;
		const values: Record<string, string> = {
			first_name: household ? (g1?.preferredName || g1?.firstName || '') : (g[0].preferred_name ?? g[0].first_name),
			last_name: household ? (g1?.lastName ?? '') : g[0].last_name,
			full_name: name,
			household_greeting: greeting,
			family_name: household ? fam : `The ${g[0].last_name} Family`,
			address_block: [name, ...(address ?? [])].join('\n'),
			first_visit_date: visits.length ? longDate(visits[0]) : '',
			last_attended: attended.length ? longDate(attended.at(-1)!) : '',
			class_name: andList(classes),
			church_name: church.name,
			pastor_name: church.pastorName,
			service_times: church.serviceTimes.join('\n'),
			today: longDate(on)
		};
		for (const k of hiddenFields(a)) values[k] = '';
		letters.push({
			householdId: household ? g[0].household_id : null,
			personId: household ? null : g[0].id,
			personIds: g.map((p) => p.id),
			addressee: name,
			address,
			zip: withAddress?.zip ?? '',
			sortName: `${firstRow.last_name} ${name}`,
			greeting: `${greeting},`,
			email: [firstRow, ...g].find((r) => r.email)?.email ?? null,
			values
		});
	}
	letters.sort((x, y) => (x.zip || '~').localeCompare(y.zip || '~') || x.sortName.localeCompare(y.sortName));
	skipped.sort((x, y) => x.name.localeCompare(y.name));
	return { letters, skipped };
}

/** The class roll facts behind {last_attended} and {class_name}: only read for someone who may see classes. */
async function personFacts(a: Actor, ids: string[]) {
	const lastAttended = new Map<string, string>();
	const classes = new Map<string, string[]>();
	if (!ids.length || hiddenFields(a).length) return { lastAttended, classes };
	const list = sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `);
	const att = await db.execute<{ id: string; d: string }>(sql`select person_id as id, max(meeting_date)::text as d from group_attendance where present and person_id in (${list}) group by person_id`);
	for (const r of att.rows) lastAttended.set(r.id, r.d);
	const cls = await db.execute<{ id: string; name: string }>(sql`
		select gm.person_id as id, g.name from group_member gm join "group" g on g.id = gm.group_id
		where g.kind = 'class' and g.deleted_at is null and gm.role = 'member' and gm.left_on is null and gm.person_id in (${list})
		order by g.name`);
	for (const r of cls.rows) (classes.get(r.id) ?? classes.set(r.id, []).get(r.id)!).push(r.name);
	return { lastAttended, classes };
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

export const eventSchema = z
	.object({ name: z.string().trim().max(200).optional(), date: z.string().trim().max(200).optional(), time: z.string().trim().max(200).optional(), place: z.string().trim().max(200).optional() })
	.default({});
export type EventFields = z.infer<typeof eventSchema>;

interface Wording {
	body: string;
	closing: string;
	signatureName: string;
	signatureTitle: string;
	signatureKey: string | null;
}
interface Extras {
	note: string | null;
	ps: string | null;
	event: EventFields;
}

function lateValues(x: Extras): Record<string, string> {
	return { note: x.note ?? '', event_name: x.event.name ?? '', event_date: x.event.date ?? '', event_time: x.event.time ?? '', event_place: x.event.place ?? '' };
}

/** What letter.typ needs for these letters, and the signature picture to copy in. */
async function typstData(letters: Recipient[], w: Wording, x: Extras) {
	const church = await getChurch();
	const settings = await letterSettings();
	const files: Record<string, string> = {};
	let image: string | null = null;
	if (w.signatureKey && SIG_KEY.test(w.signatureKey) && (await exists(signaturePath(w.signatureKey)))) {
		image = `sig-${w.signatureKey}.png`;
		files[image] = signaturePath(w.signatureKey);
	}
	const late = lateValues(x);
	const signer = w.signatureName || church.pastorName;
	return {
		files,
		data: {
			church,
			window: settings.windowEnvelope,
			layout: ADDRESS_BOX,
			letters: letters.map((l) => ({
				date: l.date ?? longDate(today()),
				address: [l.addressee, ...(l.address ?? [])],
				greeting: l.greeting,
				body: paragraphs(merge(w.body, { ...l.values, ...late })),
				closing: w.closing,
				signature: { name: signer, title: w.signatureTitle, image },
				ps: x.ps ?? ''
			}))
		}
	};
}

async function renderLetters(letters: Recipient[], w: Wording, x: Extras) {
	const { data, files } = await typstData(letters, w, x);
	return renderTypst('letter.typ', data, files);
}

// ---------------------------------------------------------------------------
// Making letters
// ---------------------------------------------------------------------------

const ids = z.array(z.string().uuid()).max(5000);
export const SOURCES = ['person', 'household', 'visitors', 'members', 'list', 'report', 'follow_up', 'sunday_school', 'mcp'] as const;

export const letterInputSchema = z.object({
	templateId: z.string().uuid('Choose a template.'),
	/** Who: people by id, every living member of a household, the people of a saved list, or of a report. */
	personIds: ids.optional(),
	householdId: z.string().uuid().optional(),
	listId: z.string().uuid().optional(),
	reportId: z.string().uuid().optional(),
	per: z.enum(['household', 'person']).default('household'),
	note: z.string().trim().max(4000).optional(),
	ps: z.string().trim().max(500).optional(),
	event: eventSchema,
	/** The wording changed for this one letter (it never touches the template). */
	body: bodyText.optional(),
	source: z.enum(SOURCES).default('person')
});
export type LetterInput = z.input<typeof letterInputSchema>;

/** The person ids a request names, by whichever way it names them. */
async function whoFor(a: Actor, d: z.infer<typeof letterInputSchema>): Promise<string[]> {
	if (d.personIds?.length) return d.personIds;
	if (d.householdId) {
		const rows = await db.execute<{ id: string }>(sql`select id from person where household_id = ${d.householdId}::uuid and deleted_at is null and deceased_date is null`);
		if (!rows.rows.length) error(404, 'Nobody lives in that household now.');
		return rows.rows.map((r) => r.id);
	}
	if (d.listId) {
		const { getSavedList } = await import('./reports');
		const { listPeople } = await import('./people');
		const saved = await getSavedList(a, d.listId);
		const filters = { ...(saved.filters as Record<string, unknown>) };
		if (!filters.status) filters.status = 'roll';
		filters.limit = 2000;
		return ((await listPeople(a, filters)) as { id: string }[]).map((p) => p.id);
	}
	if (d.reportId) {
		const { customReportPeople } = await import('../reports/custom');
		return (await customReportPeople(a, d.reportId)).personIds;
	}
	error(400, 'Choose who the letters are for.');
}

/** Checks a request and works out its letters, without saving anything. */
async function plan(a: Actor, input: unknown, opts: { requireAddress?: boolean } = {}) {
	const d = letterInputSchema.parse(input);
	const t = await loadTemplate(db, d.templateId);
	const who = await whoFor(a, d);
	const r = await recipients(a, who, d.per, opts);
	if (d.body !== undefined && r.letters.length > 1) error(400, 'Changed wording is for one letter only. Save it as a new template to send it to many.');
	return { d, t, who, ...r };
}

/**
 * Starts a batch: works out the letters now (so the page can list who has no address) and saves the
 * request. Nothing is logged until the PDF is made.
 */
export async function createBatch(actor: Actor | null, input: unknown) {
	const a = requireSend(actor);
	const p = await plan(a, input);
	if (!p.letters.length) error(400, p.skipped.length ? 'None of these people has an address on file.' : 'Choose at least one person.');
	const batch = await db.transaction(async (tx) => {
		const [b] = await tx
			.insert(schema.letterBatch)
			.values({ templateId: p.t.id, templateVersion: p.t.version, per: p.d.per, personIds: p.letters.flatMap((l) => l.personIds), note: p.d.note || null, ps: p.d.ps || null, event: p.d.event, body: p.d.body ?? null, source: p.d.source, createdBy: a.userId, createdByName: a.name })
			.returning();
		await audit(tx, a, { action: 'create', entity: 'letter_batch', entityId: b.id, meta: { template: p.t.name, version: p.t.version, letters: p.letters.length, skipped: p.skipped.length, per: p.d.per, source: p.d.source, edited: p.d.body !== undefined } });
		return b;
	});
	return {
		id: batch.id,
		template: p.t.name,
		letters: p.letters.length,
		skipped: p.skipped,
		pdfUrl: `/api/v1/letters/batches/${batch.id}/pdf`,
		labelsUrl: `/api/v1/letters/batches/${batch.id}/labels`
	};
}

async function loadBatch(id: string) {
	if (!z.string().uuid().safeParse(id).success) error(404, 'Those letters were not found.');
	const [b] = await db.select().from(schema.letterBatch).where(eq(schema.letterBatch.id, id));
	if (!b) error(404, 'Those letters were not found.');
	return b;
}

const extrasOf = (b: { note: string | null; ps: string | null; event: unknown }): Extras => ({ note: b.note, ps: b.ps, event: eventSchema.parse(b.event ?? {}) });

/** "First-time visitor letter, Dec 21, 2026": the title of a kept letter. */
export function letterTitle(templateName: string, on = today()) {
	return `${templateName}${/\bletter$/i.test(templateName.trim()) ? '' : ' letter'}, ${fmtDate(on)}`;
}

const letterFileName = (l: Recipient) => `letter-${slug(l.addressee)}.pdf`;

/** Each letter as its own PDF (to keep on the person or household), a few at a time. */
async function renderEach(letters: Recipient[], w: Wording, x: Extras) {
	const out: Buffer[] = new Array(letters.length);
	let next = 0;
	const worker = async () => {
		while (next < letters.length) {
			const i = next++;
			out[i] = await renderLetters([letters[i]], w, x);
		}
	};
	await Promise.all(Array.from({ length: Math.min(3, letters.length) }, worker));
	return out;
}

type Stored = Awaited<ReturnType<typeof storeMade>>[number];

/**
 * Logs the letters and counts each as a contact (a visit with source letter, by the sender). Each
 * letter's stored PDF (stored[i], same order) becomes a document on the person or household.
 */
async function logLetters(tx: Q, a: Actor, b: typeof schema.letterBatch.$inferSelect, letters: Recipient[], method: 'printed' | 'emailed', templateName: string, edited: boolean, stored: Stored[]) {
	const on = today();
	const out: string[] = [];
	for (const [i, l] of letters.entries()) {
		const [v] = await tx
			.insert(schema.visit)
			.values({ personId: l.personId, householdId: l.householdId, visitDate: on, outcomes: ['letter'], workers: [{ userId: a.userId, name: a.name }], note: `Letter: ${templateName}${method === 'emailed' ? ' (emailed)' : ''}`, source: 'letter', createdBy: a.userId })
			.returning({ id: schema.visit.id });
		const [row] = await tx
			.insert(schema.letterLog)
			.values({ batchId: b.id, templateId: b.templateId, templateVersion: b.templateVersion, personId: l.personId, householdId: l.householdId, personIds: l.personIds, method, note: b.note, ps: b.ps, event: b.event, finalText: edited ? b.body : null, merged: mergedOf(l), visitId: v.id, createdBy: a.userId, createdByName: a.name })
			.returning({ id: schema.letterLog.id });
		out.push(row.id);
		if (stored[i]) await recordMade(tx, a, stored[i], { personId: l.personId, householdId: l.householdId, title: letterTitle(templateName, on), fileName: letterFileName(l), source: 'letter', letterLogId: row.id });
	}
	await tx.update(schema.letterBatch).set({ doneAt: new Date() }).where(eq(schema.letterBatch.id, b.id));
	await audit(tx, a, { action: 'create', entity: 'letter_log', entityId: b.id, meta: { method, letters: letters.length, template: templateName, version: b.templateVersion, logIds: out } });
}

/** The letters of a batch as one PDF. The first time, the letters are logged. */
export async function batchPdf(actor: Actor | null, id: string) {
	const a = requireSend(actor);
	const b = await loadBatch(id);
	const v = await templateVersion(b.templateId, b.templateVersion);
	const { letters } = await recipients(a, b.personIds, b.per as 'household' | 'person');
	if (!letters.length) error(410, 'None of these people has an address on file any more.');
	const w: Wording = { ...v, body: b.body ?? v.body };
	const x = extrasOf(b);
	const pdf = await renderLetters(letters, w, x);
	// The first time: each letter's own PDF is kept on its person or household (the batch PDF is not).
	const stored = b.doneAt ? [] : await storeMade(letters.length === 1 ? [pdf] : await renderEach(letters, w, x));
	let logged = false;
	try {
		await db.transaction(async (tx) => {
			const [fresh] = await tx.select({ doneAt: schema.letterBatch.doneAt }).from(schema.letterBatch).where(eq(schema.letterBatch.id, id)).for('update');
			if (!fresh.doneAt && stored.length) {
				await logLetters(tx, a, b, letters, 'printed', v.name, b.body !== null, stored);
				logged = true;
			}
			await audit(tx, a, { action: 'pdf', entity: 'pdf', entityId: 'letters', meta: { batchId: id, letters: letters.length } });
		});
	} finally {
		// Made at the same moment by another request, or the transaction failed: drop the copies.
		if (!logged) await discardMade(stored);
	}
	return { pdf, fileName: letters.length === 1 ? letterFileName(letters[0]) : `letters-${slug(v.name)}.pdf`, count: letters.length };
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'letter';

/** Avery 5160 labels for a batch's envelopes (for envelopes without a window), in the same order. */
export async function batchLabels(actor: Actor | null, id: string) {
	const a = requireSend(actor);
	const b = await loadBatch(id);
	const { letters } = await recipients(a, b.personIds, b.per as 'household' | 'person');
	const labels: MailingLabel[] = letters.map((l) => ({ name: l.addressee, lines: l.address ?? [] }));
	const pdf = await renderTypst('labels.typ', { layout: AVERY_5160, sheets: labelSheets(labels) });
	await audit(db, a, { action: 'pdf', entity: 'pdf', entityId: 'letter_labels', meta: { batchId: id, labels: labels.length } });
	return pdf;
}

/** Summary of a batch for the page that made it. */
export async function batchSummary(actor: Actor | null, id: string) {
	const a = requireSend(actor);
	const b = await loadBatch(id);
	const v = await templateVersion(b.templateId, b.templateVersion);
	const r = await recipients(a, b.personIds, b.per as 'household' | 'person');
	return { id: b.id, template: v.name, letters: r.letters.length, skipped: r.skipped, done: Boolean(b.doneAt), pdfUrl: `/api/v1/letters/batches/${b.id}/pdf`, labelsUrl: `/api/v1/letters/batches/${b.id}/labels` };
}

/**
 * Emails one letter (its template must allow email, and the person must have an email address): the
 * letter as text, with the PDF attached. Logged as emailed, and counted as a contact.
 */
export async function emailLetter(actor: Actor | null, input: unknown) {
	const a = requireSend(actor);
	const p = await plan(a, input, { requireAddress: false });
	if (!p.t.allowEmail) error(400, `The "${p.t.name}" template is for printing only. Turn on email for it in Settings, Letters.`);
	if (p.letters.length !== 1) error(400, 'Email one letter at a time.');
	const l = p.letters[0];
	if (!l.email) error(400, 'There is no email address on file for this letter.');
	const w: Wording = { ...p.t, body: p.d.body ?? p.t.body };
	const x: Extras = { note: p.d.note || null, ps: p.d.ps || null, event: p.d.event };
	const pdf = await renderLetters([l], w, x);
	const church = await getChurch();
	const { sendEmail } = await import('../email/send');
	const merged = merge(w.body, { ...l.values, ...lateValues(x) });
	const r = await sendEmail({
		key: 'letter',
		to: l.email,
		params: {
			name: l.addressee,
			greeting: l.greeting,
			paragraphs: paragraphs(merged).map((pp) => pp.lines.map((line) => line.map((run) => run.text).join(''))),
			closing: w.closing,
			signer: [w.signatureName || church.pastorName, w.signatureTitle].filter(Boolean).join(', '),
			ps: x.ps ?? ''
		},
		recipient: l.personId ? `person:${l.personId}` : null,
		causedBy: { userId: a.userId, name: a.name },
		attachments: [{ filename: `letter-${slug(l.addressee)}.pdf`, content: pdf, contentType: 'application/pdf' }],
		now: true
	});
	if (!r.ok) error(502, r.status === 'no_mail' ? 'Email is not set up. Print the letter instead, or set up email in Settings, Church details.' : `The email was not sent: ${r.error ?? r.status}.`);
	const stored = await storeMade([pdf]);
	try {
		await db.transaction(async (tx) => {
			const [b] = await tx
				.insert(schema.letterBatch)
				.values({ templateId: p.t.id, templateVersion: p.t.version, per: p.d.per, personIds: l.personIds, note: x.note, ps: x.ps, event: x.event, body: p.d.body ?? null, source: p.d.source, createdBy: a.userId, createdByName: a.name })
				.returning();
			await audit(tx, a, { action: 'email', entity: 'letter_batch', entityId: b.id, meta: { template: p.t.name, version: p.t.version, to: l.email, edited: p.d.body !== undefined } });
			await logLetters(tx, a, b, [l], 'emailed', p.t.name, p.d.body !== undefined, stored);
		});
	} catch (e) {
		await discardMade(stored);
		throw e;
	}
	return { ok: true, to: l.email, status: r.status };
}

/**
 * One letter from the log, as it was sent: the kept PDF when there is one. A letter from before PDFs
 * were kept is made again from its log entry (the same template version, note, event and wording, and
 * the values it was made with when the log has them), and that PDF is kept from then on.
 */
export async function reprintLetter(actor: Actor | null, logId: string): Promise<{ pdf: Buffer; fileName: string } | { file: NonNullable<Awaited<ReturnType<typeof openLetterDocument>>> }> {
	const a = requireSend(actor);
	if (!z.string().uuid().safeParse(logId).success) error(404, 'Letter not found.');
	const [row] = await db.select().from(schema.letterLog).where(eq(schema.letterLog.id, logId));
	if (!row) error(404, 'Letter not found.');
	const kept = await letterDocument(logId);
	if (kept) {
		const file = await openLetterDocument(a, kept);
		if (file) return { file };
	}
	const v = await templateVersion(row.templateId, row.templateVersion);
	const snap = mergedSchema.safeParse(row.merged);
	let letter: Recipient;
	if (snap.success) {
		letter = { householdId: row.householdId, personId: row.personId, personIds: row.personIds, sortName: '', ...snap.data, address: snap.data.address };
	} else {
		const { letters } = await recipients(a, row.personIds, row.householdId ? 'household' : 'person');
		if (!letters.length) error(410, 'There is no address on file for this letter any more.');
		letter = { ...letters[0], date: longDate(row.createdAt.toISOString().slice(0, 10)) };
	}
	const pdf = await renderLetters([letter], { ...v, body: row.finalText ?? v.body }, extrasOf(row));
	await saveMade(a, { personId: row.personId, householdId: row.householdId, title: letterTitle(v.name, row.createdAt.toISOString().slice(0, 10)), fileName: letterFileName(letter), pdf, source: 'letter', letterLogId: row.id });
	await audit(db, a, { action: 'pdf', entity: 'pdf', entityId: 'letter_reprint', meta: { logId, rebuilt: true } });
	return { pdf, fileName: letterFileName(letter) };
}

// ---------------------------------------------------------------------------
// Writing one letter, and previews
// ---------------------------------------------------------------------------

/**
 * For the Write a letter dialog: every template, the facts that matter under each tile, and whether
 * this person has an email address. people.view is enough to see it; making the letter needs letters.send.
 */
export async function letterChoices(actor: Actor | null, personId: string) {
	const a = requireSend(actor);
	const [p] = await loadPeople([personId]);
	if (!p) error(404, 'Person not found.');
	const facts = await personFacts(a, [personId]);
	const household = p.household_id ? await loadPeople([p.household_id], sql`p.household_id = ${p.household_id}::uuid and p.deceased_date is null`) : [];
	return {
		templates: await listTemplates(a),
		person: { id: p.id, name: fullName(p), email: p.email, hasAddress: Boolean(p.a1), householdId: p.household_id, householdName: p.household_name, householdSize: household.length },
		facts: { firstVisitDate: p.first_visit_date, lastAttended: facts.lastAttended.get(p.id) ?? null },
		canManage: canAny(a, ...MANAGE),
		hidden: hiddenFields(a)
	};
}

/** The template's wording with this person's fields filled in, for the editable box ({note} and event fields stay). */
export async function draftLetter(actor: Actor | null, input: unknown) {
	const a = requireSend(actor);
	const p = await plan(a, input, { requireAddress: false });
	const l = p.letters[0];
	const used = fieldsIn(p.t.body);
	return {
		body: l ? merge(p.t.body, l.values, LATE_KEYS) : p.t.body,
		greeting: l?.greeting ?? null,
		addressee: l?.addressee ?? null,
		noAddress: Boolean(l && !l.address),
		/** This letter's values, so Save as a new template can put the {fields} back. */
		values: l?.values ?? {},
		skipped: p.skipped,
		usesEvent: usesEvent(p.t.body),
		allowEmail: p.t.allowEmail,
		email: l?.email ?? null,
		hidden: hiddenFields(a).filter((k) => used.includes(k))
	};
}

const SAMPLE = Object.fromEntries(MERGE_FIELDS.map((f) => [f.key, f.sample]));

const previewSchema = z.object({
	/** The template editor: this wording with the sample person. */
	sample: z.boolean().default(false),
	template: templateSchema.partial().optional(),
	/** Sharper pictures for the documentation (the dialogs use 72). */
	ppi: z.number().int().min(50).max(150).default(72)
});

async function pagesOut(letters: Recipient[], w: Wording, x: Extras, ppi = 72) {
	const { data, files } = await typstData(letters, w, x);
	const pages = await renderTypstPages('letter.typ', data, files, { ppi });
	return { pages: pages.length, images: pages.slice(0, 3).map((b) => `data:image/png;base64,${b.toString('base64')}`) };
}

/**
 * The page as it will print, as pictures (and how many pages it runs to). With sample: the template
 * editor's wording and a sample person (letters.manage). Otherwise a real letter for one person or
 * household, as it stands in the Write dialog (letters.send).
 */
export async function previewLetter(actor: Actor | null, input: unknown) {
	const raw = (input ?? {}) as Record<string, unknown>;
	const s = previewSchema.parse({ sample: raw.sample, template: raw.template, ppi: raw.ppi });
	if (s.sample) {
		const a = requireAny(actor, ...MANAGE);
		const t = templateSchema.parse({ name: 'Preview', ...s.template });
		// Church fields come from the real settings, as they will print; only the person and the event are samples.
		const church = await getChurch();
		const signatureKey = typeof raw.templateId === 'string' && z.string().uuid().safeParse(raw.templateId).success ? ((await db.select({ k: schema.letterTemplate.signatureKey }).from(schema.letterTemplate).where(eq(schema.letterTemplate.id, raw.templateId)))[0]?.k ?? null) : null;
		const sampleLetter: Recipient = {
			householdId: null,
			personId: null,
			personIds: [],
			addressee: 'Caleb and Martha Demoford',
			address: ['100 Example Street', 'Anytown, IN 47000'],
			zip: '47000',
			sortName: '',
			greeting: 'Dear Caleb and Martha,',
			email: null,
			values: { ...SAMPLE, church_name: church.name, pastor_name: church.pastorName, service_times: church.serviceTimes.join('\n'), today: longDate(today()) }
		};
		const extras: Extras = { note: SAMPLE.note, ps: '', event: { name: SAMPLE.event_name, date: SAMPLE.event_date, time: SAMPLE.event_time, place: SAMPLE.event_place } };
		return { ...(await pagesOut([sampleLetter], { ...t, signatureKey }, extras, s.ppi)), hidden: [] as string[] };
	}
	const a = requireSend(actor);
	const p = await plan(a, input, { requireAddress: false });
	if (!p.letters.length) error(400, 'Choose who the letter is for.');
	const w: Wording = { ...p.t, body: p.d.body ?? p.t.body };
	const used = fieldsIn(w.body);
	return { ...(await pagesOut(p.letters.slice(0, 1), w, { note: p.d.note || null, ps: p.d.ps || null, event: p.d.event })), hidden: hiddenFields(a).filter((k) => used.includes(k)) };
}

// ---------------------------------------------------------------------------
// The log
// ---------------------------------------------------------------------------

/** Letters to this person, or to their household with them in it, newest first. */
export async function lettersFor(actor: Actor | null, personId: string) {
	requireAny(actor, 'people.view');
	const rows = await db.execute<{ id: string; created_at: Date; method: string; name: string; version: number; by: string | null; edited: boolean; household: boolean; document_id: string | null }>(sql`
		select l.id, l.created_at, l.method, v.name, l.template_version as version, l.created_by_name as by, l.final_text is not null as edited, l.household_id is not null as household,
			(select d.id from document d where d.letter_log_id = l.id and d.deleted_at is null and d.visibility = 'people' order by d.created_at desc limit 1) as document_id
		from letter_log l join letter_template_version v on v.template_id = l.template_id and v.version = l.template_version
		where l.person_id = ${personId}::uuid or (l.household_id is not null and ${personId}::uuid = any(l.person_ids))
		order by l.created_at desc limit 50`);
	return rows.rows.map((r) => ({ id: r.id, at: r.created_at, method: r.method as 'printed' | 'emailed', template: r.name, by: r.by, edited: r.edited, household: r.household, documentId: r.document_id }));
}

/**
 * "Missed you" suggestions for the follow-up page: members who were marked present on a class roll
 * before but not in the last 4 weeks, while the church has been taking the roll (so there is data),
 * and who have had no letter in that time.
 */
export async function missedYou(actor: Actor | null) {
	requireAny(actor, 'people.view');
	const recent = await db.execute<{ n: number }>(sql`select count(*)::int as n from group_attendance where present and meeting_date >= current_date - 28`);
	if (!recent.rows[0].n) return { hasData: false, people: [] as { id: string; firstName: string; lastName: string; preferredName: string | null; lastAttended: string }[] };
	const rows = await db.execute<{ id: string; first_name: string; last_name: string; preferred_name: string | null; last_attended: string }>(sql`
		select p.id, p.first_name, p.last_name, p.preferred_name, max(a.meeting_date)::text as last_attended
		from person p join group_attendance a on a.person_id = p.id and a.present
		where p.deleted_at is null and p.deceased_date is null and ${statusSql()} in ('member', 'non_resident_member')
			and not exists (select 1 from letter_log l where (l.person_id = p.id or p.id = any(l.person_ids)) and l.created_at >= now() - interval '28 days')
		group by p.id, p.first_name, p.last_name, p.preferred_name
		having max(a.meeting_date) < current_date - 28
		order by max(a.meeting_date) desc, p.last_name, p.first_name
		limit 100`);
	return { hasData: true, people: rows.rows.map((r) => ({ id: r.id, firstName: r.first_name, lastName: r.last_name, preferredName: r.preferred_name, lastAttended: r.last_attended })) };
}

