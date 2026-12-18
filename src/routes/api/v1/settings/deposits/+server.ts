import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { requireAny } from '$lib/server/actor';
import { depositAccounts, updateDepositAccounts } from '$lib/server/services/deposits';

/** The bank accounts deposits go to (free text). */
export const GET = api(async ({ locals }) => {
	requireAny(locals.actor, 'giving.batch', 'giving.entry', 'giving.view');
	return json({ accounts: await depositAccounts() });
});
export const PATCH = api(async ({ locals, request }) => json(await updateDepositAccounts(locals.actor, await request.json())));
