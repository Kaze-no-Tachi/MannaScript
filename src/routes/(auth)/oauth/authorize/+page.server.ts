/**
 * The OAuth consent screen. Signed out, the user signs in as normal (password or Google, then two-factor)
 * and comes back here. Allow issues a one-time code to the app's return address; Deny tells the app no.
 */
import { error, redirect } from '@sveltejs/kit';
import { guard } from '#lib/server/mcp/http';
import { SCOPES, checkAuthorize, issueCode } from '#lib/server/mcp/tokens';
import { audit } from '#lib/server/audit';
import { db } from '#lib/server/db';
import type { Actions, PageServerLoad } from './$types';

async function check(url: URL) {
	await guard(url);
	const r = await checkAuthorize(url.searchParams);
	if ('redirect' in r) redirect(303, r.redirect, { external: true });
	if ('page' in r) error(400, r.page);
	return r.ok;
}

export const load: PageServerLoad = async ({ url, locals }) => {
	const req = await check(url);
	locals.formActionOrigin = new URL(req.redirectUri).origin;
	if (!locals.actor) redirect(303, `/sign-in?next=${encodeURIComponent(url.pathname + url.search)}`);
	return {
		app: req.client.name,
		returnHost: new URL(req.redirectUri).host,
		user: locals.actor.name,
		scopes: req.scopes.map((s) => ({ key: s, text: SCOPES[s] })),
		params: url.search
	};
};

export const actions: Actions = {
	allow: async ({ url, locals }) => {
		const req = await check(url);
		if (!locals.actor) redirect(303, `/sign-in?next=${encodeURIComponent(url.pathname + url.search)}`);
		await audit(db, locals.actor, { action: 'create', entity: 'oauth_consent', entityId: req.client.clientId, meta: { app: req.client.name, scopes: req.scopes, source: 'mcp' } });
		redirect(303, await issueCode(locals.actor, req), { external: true });
	},
	deny: async ({ url }) => {
		const req = await check(url);
		const u = new URL(req.redirectUri);
		u.searchParams.set('error', 'access_denied');
		u.searchParams.set('error_description', 'The user said no.');
		if (req.state) u.searchParams.set('state', req.state);
		redirect(303, u.toString(), { external: true });
	}
};
