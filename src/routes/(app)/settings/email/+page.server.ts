import { requireAny } from '#lib/server/actor';
import { db, schema } from '#lib/server/db';
import { resolveMailConfig } from '#lib/server/mail';
import { emailCatalog } from '#lib/server/email/prefs';
import { GROUP_LABEL } from '#lib/server/email/define';
import type { PageServerLoad } from './$types';

/** Settings, Email: every email MannaScript sends, the test send and the deliverability check (admin.settings). */
export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'admin.settings');
	const mail = await resolveMailConfig();
	const roles = await db.select({ key: schema.role.key, name: schema.role.name }).from(schema.role).orderBy(schema.role.name);
	return { ...(await emailCatalog(a)), groups: GROUP_LABEL, mail: mail ? { from: mail.from } : null, roles, myEmail: a.email };
};
