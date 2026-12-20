import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { updatePassSettings } from '#lib/server/pass';

/** The service-hours window for passes. Body: { minutesBefore, minutesAfter }. Needs admin.settings. */
export const PATCH = api(async ({ locals, request }) => json(await updatePassSettings(locals.actor, await request.json())));
