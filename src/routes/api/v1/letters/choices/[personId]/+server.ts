import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { letterChoices } from '#lib/server/services/letters';

/** What the Write a letter dialog offers for one person: the templates and the facts under each tile. */
export const GET = api(async ({ locals, params }) => json(await letterChoices(locals.actor, params.personId!)));
