import { requireAny } from '#lib/server/actor';
import { sentMail, LOG_STATUSES } from '#lib/server/email/admin';
import type { PageServerLoad } from './$types';

/** Sent mail: the last 200 emails, newest first (admin.settings). Never the body or a link. */
export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'admin.settings');
	const status = url.searchParams.get('status') ?? undefined;
	return { ...(await sentMail(a, { status: status && (LOG_STATUSES as readonly string[]).includes(status) ? status : undefined })), status: status ?? '' };
};
