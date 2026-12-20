import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { clerkReport } from '#lib/server/services/reports';

export const GET = api(async ({ locals, url }) => json(await clerkReport(locals.actor, Number(url.searchParams.get('year') ?? new Date().getFullYear()))));
