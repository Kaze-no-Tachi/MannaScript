import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { resetTwoFactor } from '#lib/server/userAdmin';

/** Reset two-factor (a lost phone): admin.users. Audited. */
export const DELETE = api(async ({ locals, params }) => json(await resetTwoFactor(locals.actor, params.id!)));
