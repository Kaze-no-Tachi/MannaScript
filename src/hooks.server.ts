import { json, redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { eq } from 'drizzle-orm';
import { startup } from '#lib/server/startup';
import { getAuth } from '#lib/server/auth';
import { loadActor } from '#lib/server/actor';
import { db, schema } from '#lib/server/db';
import { clearNavCounts } from '#lib/server/services/navCounts';
import { realClientIp } from '#lib/server/clientIp';
import { config } from '#lib/server/config';
import { linkRequestLimited } from '#lib/server/linkLimit';
import { crossSiteForm } from '#lib/server/csrf';

export const init: ServerInit = async () => {
	await startup();
};

/** Paths a giving-role user may reach before setting up two-factor. */
const SETUP_ALLOWED = ['/setup-2fa', '/sign-out', '/sign-in', '/api/health', '/healthz'];
const PUBLIC_ASSET = /^\/(_app|fonts|brand|favicon)/;

export const handle: Handle = async ({ event, resolve }) => {
	await startup();
	const path = event.url.pathname;
	if (crossSiteForm(event.request.method, event.request.headers.get('content-type'), event.request.headers.get('origin'), event.url, event.request.headers.get('sec-fetch-site'))) {
		const message = 'Cross-site form submissions are not allowed.';
		return path.startsWith('/api/') || (event.request.headers.get('accept') ?? '').includes('application/json') ? json({ error: message }, { status: 403 }) : new Response(message, { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
	}
	event.locals.actor = null;
	event.locals.idleExpired = false;
	let socket: string | null = null;
	try {
		socket = event.getClientAddress();
	} catch {
		socket = null;
	}
	event.locals.ip = await realClientIp({ socket, header: (n) => event.request.headers.get(n) });

	// Visit links and passes: no sign-in, so they are rate limited per address, and guessing tokens soon gets 429.
	const isPass = path === '/pass' || path.startsWith('/pass/');
	const isLink = path.startsWith('/v/') || isPass;
	if (isLink && linkRequestLimited(event.locals.ip, Date.now(), isPass ? 'pass' : 'v')) {
		return new Response('Too many tries. Wait a few minutes and open the link again.', {
			status: 429,
			headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '600', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' }
		});
	}

	if (!PUBLIC_ASSET.test(path) && path !== '/api/health' && path !== '/healthz') {
		const session = await getAuth().api.getSession({ headers: event.request.headers });
		if (session) {
			const [row] = await db
				.select({ lastSeenAt: schema.session.lastSeenAt, method: schema.session.method, pending: schema.session.secondFactorPending })
				.from(schema.session)
				.where(eq(schema.session.id, session.session.id));
			const actor = await loadActor(session.user.id, { sessionId: session.session.id, ip: event.locals.ip, method: row?.method });
			const now = Date.now();
			if (actor && row?.pending) {
				// Signed in with Google; the authenticator code is still to come. Nothing else is open.
				event.locals.pendingSecondFactor = { sessionId: session.session.id, userId: actor.userId, name: actor.name };
				if (!['/two-factor', '/sign-out'].includes(path)) {
					if (path.startsWith('/api/')) return json({ error: 'Enter your authenticator code first.' }, { status: 401 });
					redirect(303, '/two-factor');
				}
			} else if (!actor || !row) {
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
	// The OAuth consent page posts Allow or Deny and is redirected back to the app: Chrome checks that
	// redirect against form-action, so the app's registered return address is allowed on this page only.
	const fa = event.locals.formActionOrigin;
	const csp = response.headers.get('content-security-policy');
	if (fa && csp && /^https?:\/\/[^\s;'"]+$/.test(fa)) response.headers.set('content-security-policy', csp.replace("form-action 'self'", `form-action 'self' ${fa}`));
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('Referrer-Policy', isLink ? 'no-referrer' : 'same-origin');
	if (isLink) {
		// A visit link or pass page: never indexed, never cached, never sent on as a referrer.
		response.headers.set('X-Robots-Tag', 'noindex, nofollow');
		response.headers.set('Cache-Control', 'no-store');
	}
	// The camera only where photo capture needs it (a person's or household's page, and Add member).
	const camera = /^\/(members\/(new|[0-9a-f-]{36})|households\/[0-9a-f-]{36})\/?$/.test(path) ? 'camera=(self)' : 'camera=()';
	response.headers.set('Permissions-Policy', `${camera}, geolocation=(), microphone=(), payment=(), usb=()`);
	// Over https: browsers remember to use https for a year (no preload unless the church opts in).
	if (config.secureCookies) response.headers.set('Strict-Transport-Security', `max-age=31536000${process.env.HSTS_PRELOAD === 'true' ? '; includeSubDomains; preload' : ''}`);
	// Never cached; a route that already says no-store more strictly (documents: private, no-store) keeps its own.
	if (path.startsWith('/api/v1/') && !/\bno-store\b/.test(response.headers.get('Cache-Control') ?? '')) response.headers.set('Cache-Control', 'no-store');
	return response;
};
