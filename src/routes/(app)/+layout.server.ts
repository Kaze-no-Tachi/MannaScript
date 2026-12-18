import { redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db, schema } from '$lib/server/db';
import { getChurch } from '$lib/server/services/settings';
import { navCounts } from '$lib/server/services/navCounts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, url }) => {
	const a = locals.actor;
	if (!a) {
		const reason = locals.idleExpired ? '&reason=idle' : '';
		redirect(303, `/sign-in?next=${encodeURIComponent(url.pathname + url.search)}${reason}`);
	}
	const church = await getChurch();
	return {
		me: {
			name: a.name,
			email: a.email,
			roleNames: a.roleNames,
			perms: [...a.perms],
			twoFactorEnabled: a.twoFactorEnabled,
			twoFactorRequired: a.twoFactorRequired,
			largeType: a.largeType,
			theme: a.theme,
			cardLayout: (await db.select({ l: schema.user.cardLayout }).from(schema.user).where(eq(schema.user.id, a.userId)))[0]?.l ?? 'card',
			idleMinutes: a.idleMinutes
		},
		church: { name: church.name, shortName: church.shortName || church.name, logoKey: church.logoKey },
		counts: await navCounts(a)
	};
};
