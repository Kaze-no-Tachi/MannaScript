import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { emailStatement } from '#lib/server/services/statements';

export const POST = api(async ({ locals, params }) => json(await emailStatement(locals.actor, params.id!)));
