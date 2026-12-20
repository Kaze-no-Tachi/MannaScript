import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { countForm } from '#lib/server/services/attendance';

/** The count form for one date (?date=YYYY-MM-DD, default today): services, counts entered, Sunday school's reported total. */
export const GET = api(async ({ locals, url }) => json(await countForm(locals.actor, url.searchParams.get('date') ?? undefined)));
