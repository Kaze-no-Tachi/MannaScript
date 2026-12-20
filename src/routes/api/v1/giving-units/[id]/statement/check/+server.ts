import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { statementCheck } from '#lib/server/services/statements';

/** What a statement for ?year= or ?from=&to= would hold, and how many pending gifts it leaves out. */
export const GET = api(async ({ locals, params, url }) => json(await statementCheck(locals.actor, params.id!, Object.fromEntries(url.searchParams))));
