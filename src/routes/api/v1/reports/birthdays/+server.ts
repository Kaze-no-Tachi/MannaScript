import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { birthdaysAndAnniversaries } from '$lib/server/services/reports';

export const GET = api(async ({ locals, url }) => json(await birthdaysAndAnniversaries(locals.actor, Number(url.searchParams.get('month') ?? new Date().getMonth() + 1))));
