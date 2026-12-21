/**
 * Documents on people and households (documents.md): uploads, and the PDFs of letters MannaScript makes.
 *
 * - Seeing them needs people.view, plus documents.leaders for Leaders documents and pastoral.view for
 *   Pastor only ones. Adding, changing and deleting need people.edit (and pastoral.view for Pastor only).
 * - The bytes live in the storage layer under a random key and are only ever streamed through here,
 *   after the permission check, and every open and download is audited.
 * - Deleting is soft, with a reason; the file is purged 30 days later by the nightly job.
 * - Documents never go out through the MCP, visit links or passes; custom reports may count them by
 *   category but never open them.
 */
import { error } from '@sveltejs/kit';
import { and, desc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { requireAny, systemActor, type Actor } from '../actor';
import { newKey, storage } from '../storage';
import { prepareUpload, UploadRefused } from '../documentFiles';
import { DEFAULT_CATEGORIES, VISIBILITIES, titleFromFileName, uploadableBy, visibleTo, type Visibility } from '#lib/documents';

export const PURGE_AFTER_DAYS = 30;

// ---------------------------------------------------------------------------
// Settings: the category list
// ---------------------------------------------------------------------------

export const documentSettingsSchema = z.object({
	categories: z
		.array(z.string().trim().min(1, 'A category needs a name.').max(60, 'Keep a category under 60 characters.'))
		.min(1, 'Keep at least one category.')
		.max(40)
		.default(DEFAULT_CATEGORIES)
		.transform((c) => [...new Set(c)])
});
export type DocumentSettings = z.infer<typeof documentSettingsSchema>;

export async function documentSettings(): Promise<DocumentSettings> {
	const [row] = await db.select().from(schema.setting).where(eq(schema.setting.key, 'documents'));
	return documentSettingsSchema.parse(row?.value ?? {});
}

export async function updateDocumentSettings(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const after = documentSettingsSchema.parse(input);
	const before = await documentSettings();
	await db.transaction(async (tx) => {
		await tx.insert(schema.setting).values({ key: 'documents', value: after }).onConflictDoUpdate({ target: schema.setting.key, set: { value: after, updatedAt: sql`now()` } });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'documents', before, after });
	});
	return after;
}

// ---------------------------------------------------------------------------
// Who may see and change what
// ---------------------------------------------------------------------------

/** The visibilities this actor may open (none without people.view). */
export function visibilitiesFor(a: Actor | null | undefined): Visibility[] {
	if (!a || a.needsTwoFactorSetup) return [];
	return visibleTo(a.perms);
}

function requireView(actor: Actor | null | undefined) {
	return requireAny(actor, 'people.view');
}

function requireEdit(actor: Actor | null | undefined, visibility: Visibility) {
	const a = requireAny(actor, 'people.edit');
	if (!uploadableBy(a.perms).includes(visibility)) error(403, visibility === 'pastor' ? 'Only someone who can read pastoral notes can add or change a Pastor only document.' : 'Your role cannot add documents for leaders.');
	return a;
}

type Target = { personId: string; householdId?: undefined } | { householdId: string; personId?: undefined };

async function requireTarget(t: Target) {
	if (t.personId) {
		if (!z.string().uuid().safeParse(t.personId).success) error(404, 'Person not found.');
		const [p] = await db.select({ id: schema.person.id }).from(schema.person).where(and(eq(schema.person.id, t.personId), isNull(schema.person.deletedAt)));
		if (!p) error(404, 'Person not found.');
	} else {
		if (!z.string().uuid().safeParse(t.householdId).success) error(404, 'Household not found.');
		const [h] = await db.select({ id: schema.household.id }).from(schema.household).where(and(eq(schema.household.id, t.householdId!), isNull(schema.household.deletedAt)));
		if (!h) error(404, 'Household not found.');
	}
}

type Row = typeof schema.document.$inferSelect;

function shape(r: Row) {
	return {
		id: r.id,
		personId: r.personId,
		householdId: r.householdId,
		title: r.title,
		category: r.category,
		fileName: r.originalName,
		contentType: r.contentType,
		size: r.size,
		source: r.source as 'upload' | 'letter' | 'letter_of_transfer',
		letterLogId: r.letterLogId,
		visibility: r.visibility as Visibility,
		by: r.uploadedByName,
		at: r.createdAt
	};
}
export type DocumentItem = ReturnType<typeof shape>;

/** Audit detail: a Pastor only document's title stays out of the log, which more people can read. */
const auditMeta = (r: Pick<Row, 'title' | 'category' | 'visibility' | 'personId' | 'householdId' | 'source'>, extra: Record<string, unknown> = {}) => ({
	...(r.visibility === 'pastor' ? {} : { title: r.title }),
	category: r.category,
	visibility: r.visibility,
	source: r.source,
	...(r.personId ? { personId: r.personId } : {}),
	...(r.householdId ? { householdId: r.householdId } : {}),
	...extra
});

/** A document the actor may open: 404 when there is none (or it was deleted), 403 when their role may not open it. */
async function loadVisible(a: Actor, id: string) {
	if (!z.string().uuid().safeParse(id).success) error(404, 'Document not found.');
	const [r] = await db.select().from(schema.document).where(and(eq(schema.document.id, id), isNull(schema.document.deletedAt)));
	if (!r) error(404, 'Document not found.');
	if (!visibilitiesFor(a).includes(r.visibility as Visibility)) error(403, r.visibility === 'pastor' ? 'Only the pastor can open this document.' : 'This document is for leaders. Your role cannot open it.');
	return r;
}

// ---------------------------------------------------------------------------
// Listing
// ---------------------------------------------------------------------------

/**
 * Documents on a person (with their household's, marked as such), or on a household, newest first:
 * only the visibilities the actor may open.
 */
export async function listDocuments(actor: Actor | null, t: Target) {
	const a = requireView(actor);
	await requireTarget(t);
	const vis = visibilitiesFor(a);
	let where;
	if (t.personId) {
		const [p] = await db.select({ householdId: schema.person.householdId }).from(schema.person).where(eq(schema.person.id, t.personId));
		where = p?.householdId ? sql`(${schema.document.personId} = ${t.personId} or ${schema.document.householdId} = ${p.householdId})` : eq(schema.document.personId, t.personId);
	} else where = eq(schema.document.householdId, t.householdId!);
	const rows = await db
		.select()
		.from(schema.document)
		.where(and(where, isNull(schema.document.deletedAt), inArray(schema.document.visibility, vis)))
		.orderBy(desc(schema.document.createdAt));
	return rows.map(shape);
}

/** What the Add a document dialog offers this actor. */
export async function uploadChoices(actor: Actor | null) {
	const a = requireView(actor);
	return { categories: (await documentSettings()).categories, visibilities: uploadableBy(a.perms) };
}

// ---------------------------------------------------------------------------
// Adding, changing, deleting
// ---------------------------------------------------------------------------

const uploadSchema = z.object({
	title: z.string().trim().max(200, 'Keep the title under 200 characters.').optional(),
	category: z.string().trim().min(1, 'Choose a category.').max(60),
	visibility: z.enum(VISIBILITIES).default('people')
});

/** Stores the bytes under a new key; returns what the document row needs. */
async function storeBytes(bytes: Buffer, contentType: string) {
	const key = newKey('documents');
	const stored = await storage().put(key, bytes, contentType);
	return { storageKey: key, size: stored.size, sha256: stored.sha256 };
}

/** One uploaded file: checked, cleaned, stored, recorded and audited. */
export async function uploadDocument(actor: Actor | null, t: Target, input: { file: File | null; title?: string; category?: string; visibility?: string }) {
	requireAny(requireAny(actor, 'people.edit'), 'people.view');
	const d = uploadSchema.parse({ title: input.title || undefined, category: input.category, visibility: input.visibility || undefined });
	const a = requireEdit(actor, d.visibility);
	await requireTarget(t);
	const file = input.file;
	if (!file || typeof file.arrayBuffer !== 'function' || !file.size) error(400, 'Choose a file to add.');
	let prepared;
	try {
		prepared = await prepareUpload(file.name || 'The file', new Uint8Array(await file.arrayBuffer()));
	} catch (e) {
		if (e instanceof UploadRefused) error(400, e.message);
		throw e;
	}
	const stored = await storeBytes(prepared.bytes, prepared.contentType);
	try {
		const row = await db.transaction(async (tx) => {
			const [r] = await tx
				.insert(schema.document)
				.values({
					personId: t.personId ?? null,
					householdId: t.householdId ?? null,
					title: d.title || titleFromFileName(prepared.fileName),
					category: d.category,
					originalName: prepared.fileName.slice(0, 255),
					contentType: prepared.contentType,
					...stored,
					source: 'upload',
					visibility: d.visibility,
					uploadedBy: a.userId,
					uploadedByName: a.name
				})
				.returning();
			await audit(tx, a, { action: 'create', entity: 'document', entityId: r.id, meta: auditMeta(r, { size: r.size, contentType: r.contentType }) });
			return r;
		});
		return shape(row);
	} catch (e) {
		await storage().remove(stored.storageKey).catch(() => {});
		throw e;
	}
}

const updateSchema = z.object({
	title: z.string().trim().min(1, 'A document needs a title.').max(200).optional(),
	category: z.string().trim().min(1).max(60).optional(),
	visibility: z.enum(VISIBILITIES).optional()
});

export async function updateDocument(actor: Actor | null, id: string, input: unknown) {
	const a0 = requireAny(actor, 'people.edit');
	const d = updateSchema.parse(input);
	const before = await loadVisible(a0, id);
	requireEdit(a0, before.visibility as Visibility);
	if (d.visibility) requireEdit(a0, d.visibility);
	const after = await db.transaction(async (tx) => {
		const [r] = await tx.update(schema.document).set(d).where(eq(schema.document.id, id)).returning();
		await audit(tx, a0, { action: 'update', entity: 'document', entityId: id, before: auditMeta(before), after: auditMeta(r) });
		return r;
	});
	return shape(after);
}

/** Soft delete with a reason. The file stays for 30 days, then the nightly job purges it. */
export async function deleteDocument(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'people.edit');
	const { reason } = z.object({ reason: z.string().trim().min(1, 'Say why it is being deleted.').max(500) }).parse(input);
	const r = await loadVisible(a, id);
	requireEdit(a, r.visibility as Visibility);
	await db.transaction(async (tx) => {
		await tx.update(schema.document).set({ deletedAt: new Date(), deletedBy: a.userId, deleteReason: reason }).where(eq(schema.document.id, id));
		await audit(tx, a, { action: 'delete', entity: 'document', entityId: id, meta: auditMeta(r, { reason }) });
	});
	return { ok: true };
}

// ---------------------------------------------------------------------------
// Opening
// ---------------------------------------------------------------------------

/** Streams a document after the check, and audits the open or download. */
export async function openDocument(actor: Actor | null, id: string, download = false) {
	const a = requireView(actor);
	const r = await loadVisible(a, id);
	const file = await storage().open(r.storageKey);
	if (!file) error(410, 'The file for this document is missing. Ask your administrator to restore it from a backup.');
	await audit(db, a, { action: download ? 'export' : 'open', entity: 'document', entityId: r.id, meta: auditMeta(r, { download }) });
	return { body: file.body, size: file.size, contentType: r.contentType, fileName: r.originalName };
}

/**
 * The response for a document: the file with headers that keep it a file. It is never cached, never
 * sniffed into another type, and runs nothing (a sandboxing Content-Security-Policy).
 */
export function documentResponse(f: { body: ReadableStream<Uint8Array>; size: number; contentType: string; fileName: string }, download: boolean) {
	const ascii = f.fileName.replace(/[^\w. -]/g, '_').replace(/"/g, '') || 'document';
	return new Response(f.body, {
		headers: {
			'content-type': f.contentType,
			'content-length': String(f.size),
			'content-disposition': `${download ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
			'x-content-type-options': 'nosniff',
			'content-security-policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
			'cache-control': 'private, no-store',
			'cross-origin-resource-policy': 'same-origin'
		}
	});
}

// ---------------------------------------------------------------------------
// PDFs MannaScript makes: letters and letters of transfer
// ---------------------------------------------------------------------------

export interface MadeDocument {
	personId: string | null;
	householdId: string | null;
	title: string;
	fileName: string;
	pdf: Buffer;
	source: 'letter' | 'letter_of_transfer';
	letterLogId?: string | null;
}

/**
 * Stores PDFs before the transaction that records them (storage is not transactional). Returns one
 * stored file per PDF; call recordMade inside the transaction, and discardMade if it fails.
 */
export async function storeMade(pdfs: Buffer[]) {
	const out = [];
	for (const pdf of pdfs) out.push(await storeBytes(pdf, 'application/pdf'));
	return out;
}

export async function discardMade(stored: { storageKey: string }[]) {
	for (const s of stored) await storage().remove(s.storageKey).catch(() => {});
}

/** Records a stored letter PDF as a document (category Letter, visibility People), and audits it. */
export async function recordMade(tx: Q, a: Actor, stored: { storageKey: string; size: number; sha256: string }, d: Omit<MadeDocument, 'pdf'>) {
	const [r] = await tx
		.insert(schema.document)
		.values({
			personId: d.personId,
			householdId: d.personId ? null : d.householdId,
			title: d.title.slice(0, 200),
			category: 'Letter',
			originalName: d.fileName.slice(0, 255),
			contentType: 'application/pdf',
			...stored,
			source: d.source,
			letterLogId: d.letterLogId ?? null,
			visibility: 'people',
			uploadedBy: a.userId,
			uploadedByName: a.name
		})
		.returning();
	await audit(tx, a, { action: 'create', entity: 'document', entityId: r.id, meta: auditMeta(r, { size: r.size, letterLogId: r.letterLogId }) });
	return r;
}

/** Stores and records one PDF in its own transaction (letters of transfer, rebuilt old letters). */
export async function saveMade(a: Actor, d: MadeDocument) {
	const [stored] = await storeMade([d.pdf]);
	try {
		return await db.transaction((tx) => recordMade(tx, a, stored, d));
	} catch (e) {
		await discardMade([stored]);
		throw e;
	}
}

/** The kept PDF of a letter in the log, if there is one (not deleted). */
export async function letterDocument(logId: string) {
	const [r] = await db
		.select()
		.from(schema.document)
		.where(and(eq(schema.document.letterLogId, logId), isNull(schema.document.deletedAt)))
		.orderBy(desc(schema.document.createdAt))
		.limit(1);
	return r ?? null;
}

/** Opens a kept letter PDF for someone who may print letters again (letters.send), audited as an open. */
export async function openLetterDocument(a: Actor, r: Row) {
	const file = await storage().open(r.storageKey);
	if (!file) return null;
	await audit(db, a, { action: 'open', entity: 'document', entityId: r.id, meta: auditMeta(r, { download: false, letterLogId: r.letterLogId }) });
	return { body: file.body, size: file.size, contentType: r.contentType, fileName: r.originalName };
}

/** Whether a letter of transfer with this title is already kept on the person. */
export async function hasMade(personId: string, source: MadeDocument['source'], title: string) {
	const [r] = await db
		.select({ id: schema.document.id })
		.from(schema.document)
		.where(and(eq(schema.document.personId, personId), eq(schema.document.source, source), eq(schema.document.title, title), isNull(schema.document.deletedAt)))
		.limit(1);
	return Boolean(r);
}

// ---------------------------------------------------------------------------
// The nightly purge
// ---------------------------------------------------------------------------

/**
 * Removes the files of documents deleted more than 30 days ago and marks them purged. The row stays
 * (who added and deleted it, and why); each purge is audited.
 */
export async function purgeDeletedDocuments(now = new Date()) {
	const cutoff = new Date(now.getTime() - PURGE_AFTER_DAYS * 24 * 60 * 60 * 1000);
	const rows = await db
		.select()
		.from(schema.document)
		.where(and(isNotNull(schema.document.deletedAt), lt(schema.document.deletedAt, cutoff), isNull(schema.document.purgedAt)));
	const system = systemActor();
	let purged = 0;
	for (const r of rows) {
		await storage().remove(r.storageKey);
		await db.transaction(async (tx) => {
			await tx.update(schema.document).set({ purgedAt: now }).where(eq(schema.document.id, r.id));
			await audit(tx, system, { action: 'delete', entity: 'document', entityId: r.id, meta: auditMeta(r, { purged: true, deletedAt: r.deletedAt }) });
		});
		purged++;
	}
	return { purged };
}
