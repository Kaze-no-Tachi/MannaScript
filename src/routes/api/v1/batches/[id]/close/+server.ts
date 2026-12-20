import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { closeBatch } from '#lib/server/services/batches';

export const POST = api(async ({ locals, params }) => json(await closeBatch(locals.actor, params.id!)));
