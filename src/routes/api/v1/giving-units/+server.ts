import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createUnit, listUnits } from '#lib/server/services/giving';

export const GET = api(async ({ locals, url }) =>
	json(await listUnits(locals.actor, { q: url.searchParams.get('q') ?? undefined, year: url.searchParams.get('year') ? Number(url.searchParams.get('year')) : undefined }))
);
export const POST = api(async ({ locals, request }) => json(await createUnit(locals.actor, await request.json()), { status: 201 }));
