import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { issueStatement, unitStatements } from '#lib/server/services/statements';

export const GET = api(async ({ locals, params }) => json(await unitStatements(locals.actor, params.id!)));
/** Issues a statement to this giver for { year } or { from, to }. */
export const POST = api(async ({ locals, params, request }) => json(await issueStatement(locals.actor, params.id!, await request.json()), { status: 201 }));
