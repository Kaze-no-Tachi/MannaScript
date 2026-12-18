import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { createBatch, listBatches } from '$lib/server/services/batches';

export const GET = api(async ({ locals, url }) => json(await listBatches(locals.actor, { year: url.searchParams.get('year') ? Number(url.searchParams.get('year')) : undefined })));
export const POST = api(async ({ locals, request }) => json(await createBatch(locals.actor, await request.json()), { status: 201 }));
