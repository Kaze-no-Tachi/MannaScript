import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { updateWeeklySummaryRoles } from '#lib/server/email/prefs';

/** The roles that get the weekly summary (admin.settings, audited). */
export const PUT = api(async ({ locals, request }) => json(await updateWeeklySummaryRoles(locals.actor, await request.json())));
