import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { registrationOptions } from '#lib/server/passkeys';

export const POST = api(async ({ locals }) => json(await registrationOptions(locals.actor)));
