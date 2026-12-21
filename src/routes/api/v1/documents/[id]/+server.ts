import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { deleteDocument, updateDocument } from '#lib/server/services/documents';

/** Change the title, category or visibility (people.edit; Pastor only needs pastoral.view too). */
export const PATCH = api(async (e) => json(await updateDocument(e.locals.actor, e.params.id!, await e.request.json().catch(() => ({})))));

/** Soft delete with a reason ({ reason }); the file is purged 30 days later. */
export const DELETE = api(async (e) => json(await deleteDocument(e.locals.actor, e.params.id!, await e.request.json().catch(() => ({})))));
