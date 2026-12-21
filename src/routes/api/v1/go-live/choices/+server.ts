import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { saveChoices } from '#lib/server/services/goLive';

/** Choices for the real records that touch demo data: { choices: [{ id, choice }] }, or { reset: true }. */
export const PUT = api(async ({ locals, request }) => json(await saveChoices(locals.actor, await request.json())));
