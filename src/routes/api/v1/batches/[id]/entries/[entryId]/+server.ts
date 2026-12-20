import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { deleteEntry } from '#lib/server/services/batches';

export const DELETE = api(async ({ locals, params }) => json(await deleteEntry(locals.actor, params.id!, params.entryId!)));
