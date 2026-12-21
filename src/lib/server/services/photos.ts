/**
 * Photos live in the storage layer (src/lib/server/storage.ts) as photos/<key>.jpg and photos/<key>_t.jpg:
 * on the photos volume with the local backend, in R2 with the r2 backend. They are only ever served
 * through /photos/[key], which checks that the signed-in user may see the person or household. There
 * are no public URLs.
 */
import { error } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { db, schema } from '../db';
import { audit } from '../audit';
import { can, requireAny, requirePersonVisible, type Actor } from '../actor';
import { storage } from '../storage';

const MAX_BYTES = 15 * 1024 * 1024;
const KEY = /^[0-9a-f-]{36}$/;

/** The storage key of a photo or its thumbnail. */
export function photoStorageKey(key: string, size: 'full' | 'thumb' = 'full') {
	if (!KEY.test(key)) error(400, 'Bad photo key.');
	return size === 'thumb' ? `photos/${key}_t.jpg` : `photos/${key}.jpg`;
}

/** The photo's bytes for a PDF, or null when the file is missing (the PDF then goes without it). */
export async function photoBytes(key: string, size: 'full' | 'thumb' = 'full'): Promise<Buffer | null> {
	if (!KEY.test(key)) return null;
	try {
		return await storage().read(photoStorageKey(key, size));
	} catch (e) {
		console.error('[photos] could not read', key, (e as Error).message);
		return null;
	}
}

/** Resizes, applies the camera's rotation, and drops all metadata (including GPS location). */
export async function processImage(input: Buffer) {
	const base = sharp(input, { failOn: 'error', limitInputPixels: 80_000_000 }).rotate();
	const full = await base.clone().resize(800, 800, { fit: 'cover', position: 'attention' }).jpeg({ quality: 85, mozjpeg: true }).toBuffer();
	const thumb = await base.clone().resize(160, 160, { fit: 'cover', position: 'attention' }).jpeg({ quality: 80 }).toBuffer();
	return { full, thumb };
}

/** Processes and saves an uploaded picture; returns its key. */
export async function store(file: File) {
	if (!file || typeof file.arrayBuffer !== 'function') error(400, 'Choose a photo to upload.');
	if (file.size > MAX_BYTES) error(413, 'That photo is too large (15 MB limit).');
	if (file.type && !file.type.startsWith('image/')) error(400, 'That file is not a picture.');
	let out;
	try {
		out = await processImage(Buffer.from(await file.arrayBuffer()));
	} catch {
		error(400, 'That file could not be read as a picture.');
	}
	const key = randomUUID();
	await storage().put(photoStorageKey(key, 'full'), out.full, 'image/jpeg');
	await storage().put(photoStorageKey(key, 'thumb'), out.thumb, 'image/jpeg');
	return key;
}

export async function removeFiles(key: string | null) {
	if (!key || !KEY.test(key)) return;
	await storage().remove(photoStorageKey(key, 'full'));
	await storage().remove(photoStorageKey(key, 'thumb'));
}

export async function setPersonPhoto(actor: Actor | null, personId: string, file: File | null) {
	const a = requireAny(actor, 'people.edit');
	const [before] = await db.select().from(schema.person).where(and(eq(schema.person.id, personId), isNull(schema.person.deletedAt)));
	if (!before) error(404, 'Person not found.');
	const key = file ? await store(file) : null;
	const after = await db.transaction(async (tx) => {
		const [row] = await tx.update(schema.person).set({ photoKey: key, updatedAt: new Date() }).where(eq(schema.person.id, personId)).returning();
		await audit(tx, a, { action: 'update', entity: 'person', entityId: personId, before: { photoKey: before.photoKey }, after: { photoKey: key }, meta: { photo: key ? 'replaced' : 'removed' } });
		return row;
	});
	await removeFiles(before.photoKey);
	return { photoKey: after.photoKey };
}

export async function setHouseholdPhoto(actor: Actor | null, householdId: string, file: File | null) {
	const a = requireAny(actor, 'people.edit');
	const [before] = await db.select().from(schema.household).where(and(eq(schema.household.id, householdId), isNull(schema.household.deletedAt)));
	if (!before) error(404, 'Household not found.');
	const key = file ? await store(file) : null;
	const after = await db.transaction(async (tx) => {
		const [row] = await tx.update(schema.household).set({ photoKey: key, updatedAt: new Date() }).where(eq(schema.household.id, householdId)).returning();
		await audit(tx, a, { action: 'update', entity: 'household', entityId: householdId, before: { photoKey: before.photoKey }, after: { photoKey: key }, meta: { photo: key ? 'replaced' : 'removed' } });
		return row;
	});
	await removeFiles(before.photoKey);
	return { photoKey: after.photoKey };
}

/** Returns the image bytes if the actor may see whoever the photo belongs to; 404 otherwise. */
export async function readPhoto(actor: Actor | null, key: string, size: 'full' | 'thumb') {
	const a = requireAny(actor, 'people.view', 'people.class');
	if (!KEY.test(key)) error(404, 'Not found.');
	const [p] = await db.select({ id: schema.person.id }).from(schema.person).where(and(eq(schema.person.photoKey, key), isNull(schema.person.deletedAt)));
	if (p) await requirePersonVisible(a, p.id);
	else {
		const [h] = await db.select({ id: schema.household.id }).from(schema.household).where(and(eq(schema.household.photoKey, key), isNull(schema.household.deletedAt)));
		if (!h || !can(a, 'people.view')) error(404, 'Not found.');
	}
	const bytes = await storage().read(photoStorageKey(key, size));
	if (!bytes) error(404, 'Not found.');
	return bytes;
}
