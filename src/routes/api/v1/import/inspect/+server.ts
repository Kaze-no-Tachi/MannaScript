import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { inspectUpload } from '#lib/server/import/service';

export const POST = api(async ({ locals, request }) => json(await inspectUpload(locals.actor, await request.formData().catch(() => new FormData()))));
