import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { visitationWorkers } from '$lib/server/services/visits';

export const GET = api(async ({ locals }) => json(await visitationWorkers(locals.actor)));
