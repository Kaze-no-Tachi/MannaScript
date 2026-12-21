import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { sentMail } from '#lib/server/email/admin';

/** The sent-mail log: who, which email, when and how it went. Never the body or a link (admin.settings). */
export const GET = api(async ({ locals, url }) => json(await sentMail(locals.actor, Object.fromEntries(url.searchParams))));
