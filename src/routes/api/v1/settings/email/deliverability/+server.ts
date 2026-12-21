import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { checkDeliverability } from '#lib/server/email/admin';

/** Looks up SPF, DKIM and DMARC for the send-from domain, on demand only (admin.settings). */
export const POST = api(async ({ locals }) => json(await checkDeliverability(locals.actor)));
