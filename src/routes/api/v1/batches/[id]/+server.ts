import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { deleteBatch, getBatch, updateBatch } from '$lib/server/services/batches';

export const GET = api(async ({ locals, params }) => json(await getBatch(locals.actor, params.id!)));
export const PATCH = api(async ({ locals, params, request }) => json(await updateBatch(locals.actor, params.id!, await request.json())));
export const DELETE = api(async ({ locals, params }) => json(await deleteBatch(locals.actor, params.id!)));
