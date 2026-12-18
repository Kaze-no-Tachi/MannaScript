import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { importOptions } from '$lib/server/import/service';

export const GET = api(async ({ locals }) => json(await importOptions(locals.actor)));
