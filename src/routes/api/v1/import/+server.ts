import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { importUpload } from '#lib/server/import/service';

/** Multipart: file, target (people|giving), preset, mapping (JSON), dryRun (default true). */
export const POST = api(async ({ locals, request }) => json(await importUpload(locals.actor, await request.formData().catch(() => new FormData()))));
