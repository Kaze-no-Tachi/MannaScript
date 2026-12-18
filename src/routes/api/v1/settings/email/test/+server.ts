import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { sendTestEmail } from '$lib/server/services/settings';

/** Sends a test message with the saved settings. Writes no audit row: it changes nothing. */
export const POST = api(async ({ locals, request }) => json(await sendTestEmail(locals.actor, await request.json())));
