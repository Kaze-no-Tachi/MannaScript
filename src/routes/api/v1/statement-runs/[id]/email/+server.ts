import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { emailRun } from '#lib/server/services/statements';

export const POST = api(async ({ locals, params }) => json(await emailRun(locals.actor, params.id!), { status: 202 }));
