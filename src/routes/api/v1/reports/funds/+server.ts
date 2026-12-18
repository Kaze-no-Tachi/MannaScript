import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { fundReport } from '$lib/server/services/giving';

export const GET = api(async ({ locals, url }) => json(await fundReport(locals.actor, Number(url.searchParams.get('year') ?? new Date().getFullYear()))));
