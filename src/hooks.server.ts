import { json, redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { eq } from 'drizzle-orm';
import { startup } from '$lib/server/startup';
import { getAuth } from '$lib/server/auth';
import { loadActor } from '$lib/server/actor';
import { db, schema } from '$lib/server/db';
import { clearNavCounts } from '$lib/server/services/navCounts';

export const init: ServerInit = async () => {
	await startup();
};

/** Paths a giving-role user may reach before setting up two-factor. */
const SETUP_ALLOWED = ['/setup-2fa', '/sign-out', '/sign-in', '/api/health'];
const PUBLIC_ASSET = /^\/(_app|fonts|brand|favicon)/;

export const handle: Handle = async ({ event, resolve }) => {
	await startup();
	const path = event.url.pathname;
	event.locals.actor = null;
	event.locals.idleExpired = false;

	if (!PUBLIC_ASSET.test(path) && path !== '/api/health') {
		const session = await getAuth().api.getSession({ headers: event.request.headers });
		if (session) {
			let ip: string | null = null;
			try {
				ip = event.getClientAddress();
			} catch {
				ip = null;
			}
			const actor = await loadActor(session.user.id, { sessionId: session.session.id, ip });
			const [row] = await db
				.select({ lastSeenAt: schema.session.lastSeenAt })
				.from(schema.session)
				.where(eq(schema.session.id, session.session.id));
			const now = Date.now();
			if (!actor || !row) {
				await db.delete(schema.session).where(eq(schema.session.id, session.session.id));
			} else if (now - row.lastSeenAt.getTime() > actor.idleMinutes * 60_000) {
				// Idle too long for the strictest of this user's roles: end the session.
				await db.delete(schema.session).where(eq(schema.session.id, session.session.id));
				event.locals.idleExpired = true;
			} else {
				if (now - row.lastSeenAt.getTime() > 30_000) {
					await db.update(schema.session).set({ lastSeenAt: new Date(now) }).where(eq(schema.session.id, session.session.id));
				}
				event.locals.actor = actor;
			}
		}

		const actor = event.locals.actor;
		if (actor?.needsTwoFactorSetup && !SETUP_ALLOWED.some((p) => path === p || path.startsWith(p + '/'))) {
			if (path.startsWith('/api/')) {
				return json({ error: 'Set up two-factor sign-in first.' }, { status: 403 });
			}
			redirect(303, '/setup-2fa');
		}
	}

	const large = event.locals.actor?.largeType ? 'large-type' : '';
	// A saved light or dark choice is on <html> in the first response, so there is no flash of the
	// wrong theme. "system" (and signed-out pages) is resolved by the inline script in app.html.
	const theme = event.locals.actor?.theme ?? 'system';
	const themeAttrs = theme === 'system' ? 'data-theme-pref="system"' : `data-theme="${theme}" data-theme-pref="${theme}"`;
	const response = await resolve(event, {
		transformPageChunk: ({ html }) => html.replace('%ms.htmlclass%', large).replace('%ms.theme%', themeAttrs)
	});
	// The user saved something: their menu counts are recomputed on the next page, so their own action shows at once.
	if (event.locals.actor && !['GET', 'HEAD', 'OPTIONS'].includes(event.request.method)) clearNavCounts(event.locals.actor.userId);
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('Referrer-Policy', 'same-origin');
	response.headers.set('Permissions-Policy', 'camera=(self), geolocation=(), microphone=()');
	if (path.startsWith('/api/v1/')) response.headers.set('Cache-Control', 'no-store');
	return response;
};
