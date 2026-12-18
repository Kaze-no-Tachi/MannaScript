import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { listTags } from '$lib/server/services/tags';

export const GET = api(async ({ locals }) => json(await listTags(locals.actor)));
