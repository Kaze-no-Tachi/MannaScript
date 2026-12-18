import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { setFaithPromise, unitFaithPromise } from '$lib/server/services/faithPromise';

export const GET = api(async ({ locals, params, url }) => json(await unitFaithPromise(locals.actor, params.id!, Number(url.searchParams.get('year') ?? new Date().getFullYear()))));
/** Sets the unit's faith promise for a year; an amount of 0 removes it. */
export const PUT = api(async ({ locals, params, request }) => json(await setFaithPromise(locals.actor, params.id!, await request.json())));
