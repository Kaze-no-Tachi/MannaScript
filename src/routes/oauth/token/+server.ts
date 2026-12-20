import { json } from '@sveltejs/kit';
import { CORS, NO_STORE, guard, preflight } from '#lib/server/mcp/http';
import { OAuthError, tokenRequest } from '#lib/server/mcp/tokens';
import { mcpLimited } from '#lib/server/mcp/limits';
import type { RequestHandler } from './$types';

/** The token endpoint: authorization_code (with PKCE) and refresh_token, form-encoded as OAuth requires. */
export const POST: RequestHandler = async ({ url, request, locals }) => {
	await guard(url);
	if (mcpLimited(`token:${locals.ip ?? 'none'}`, 60, 60_000)) return json({ error: 'invalid_request', error_description: 'Too many requests.' }, { status: 429, headers: CORS });
	const form = new URLSearchParams(await request.text());
	try {
		return json(await tokenRequest(form, locals.ip ?? null), { headers: { ...CORS, ...NO_STORE } });
	} catch (e) {
		if (e instanceof OAuthError) {
			console.warn('[mcp] token request refused:', e.code, e.message);
			return json({ error: e.code, error_description: e.message }, { status: e.status, headers: { ...CORS, ...NO_STORE } });
		}
		throw e;
	}
};
export const OPTIONS: RequestHandler = async () => preflight();
