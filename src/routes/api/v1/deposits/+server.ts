import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { createDeposit, listDeposits } from '$lib/server/services/deposits';

export const GET = api(async ({ locals, url }) => json(await listDeposits(locals.actor, url.searchParams.get('year') ? Number(url.searchParams.get('year')) : undefined)));
export const POST = api(async ({ locals, request }) => json(await createDeposit(locals.actor, await request.json()), { status: 201 }));
